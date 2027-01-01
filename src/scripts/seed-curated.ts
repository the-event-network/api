import "../config/loadEnv";
import crypto from "node:crypto";
import { Types } from "mongoose";
import { delPattern } from "../cache";
import { disconnectCache, ensureCacheConnected } from "../cache/connection";
import {
  assertEnvironmentTarget,
  databaseNameFromUri,
} from "../config/envGuard";
import { Category, Comment, Event, Rating, User } from "../models";
import {
  curatedCategoryNames,
  curatedEvents,
  curatedPeople,
  CuratedEvent,
  CuratedPerson,
} from "../seeder/curated";
import { printError, printLine } from "../utils/cli";
import { hasFlag, readOption } from "./cliArgs";
import { DEFAULT_MONGODB_URI, withMongoConnection } from "./mongoConnection";

export interface SeedCuratedOptions {
  apply?: boolean;
  dryRun?: boolean;
  uri?: string;
}

export interface CollectionCounts {
  created: number;
  existing: number;
}

export interface UserCounts extends CollectionCounts {
  disabled: number;
}

export interface SeedCuratedTotals {
  users: number;
  events: number;
  comments: number;
  ratings: number;
}

export interface SeedCuratedResult {
  dryRun: boolean;
  categories: CollectionCounts;
  users: UserCounts;
  events: CollectionCounts;
  comments: CollectionCounts;
  ratings: CollectionCounts;
  attendees: CollectionCounts;
  totals?: SeedCuratedTotals;
  cacheInvalidated: boolean;
}

interface MatchedUser {
  _id: Types.ObjectId;
  username: string;
  email: string;
  disabled: boolean;
}

interface ExistingEvent {
  _id: Types.ObjectId;
  createdBy: Types.ObjectId;
  users: Types.ObjectId[];
}

interface ResolvedEvent {
  event: CuratedEvent;
  eventId?: Types.ObjectId;
  organizerId?: Types.ObjectId;
  attendeeIds: Set<string>;
}

function emptyCounts(): CollectionCounts {
  return { created: 0, existing: 0 };
}

function randomCuratedPassword(): string {
  return `Cur-${crypto.randomBytes(12).toString("hex")}#1`;
}

function eventKey(title: string, startDate: Date, location: string): string {
  return `${title}|${startDate.getTime()}|${location}`;
}

function pairKey(eventId: Types.ObjectId, userId: Types.ObjectId): string {
  return `${String(eventId)}:${String(userId)}`;
}

async function ensureCategories(
  names: string[],
  dryRun: boolean,
  counts: CollectionCounts,
): Promise<Map<string, Types.ObjectId>> {
  const existingDocs = await Category.find({ name: { $in: names } }).select(
    "name",
  );
  const categoryIds = new Map<string, Types.ObjectId>();
  for (const doc of existingDocs) categoryIds.set(doc.name, doc._id);
  const missing = names.filter((name) => !categoryIds.has(name));
  counts.existing = names.length - missing.length;
  counts.created = missing.length;

  if (dryRun || missing.length === 0) return categoryIds;

  await Category.bulkWrite(
    missing.map((name) => ({
      updateOne: {
        filter: { name },
        update: { $setOnInsert: { name } },
        upsert: true,
      },
    })),
  );
  const createdDocs = await Category.find({
    name: { $in: missing },
  }).select("name");
  for (const doc of createdDocs) categoryIds.set(doc.name, doc._id);
  return categoryIds;
}

async function loadMatchedUsers(): Promise<{
  byUsername: Map<string, MatchedUser>;
  byEmail: Map<string, MatchedUser>;
}> {
  const usernames = curatedPeople.map((person) => person.username);
  const emails = curatedPeople.map((person) => person.email.toLowerCase());
  const docs = await User.find({
    $or: [{ username: { $in: usernames } }, { email: { $in: emails } }],
  }).select("username email disabled");
  const byUsername = new Map<string, MatchedUser>();
  const byEmail = new Map<string, MatchedUser>();
  for (const doc of docs) {
    const matched: MatchedUser = {
      _id: doc._id,
      username: doc.username,
      email: doc.email,
      disabled: Boolean(doc.disabled),
    };
    byUsername.set(matched.username, matched);
    byEmail.set(matched.email.toLowerCase(), matched);
  }
  return { byUsername, byEmail };
}

function createCuratedUser(
  person: CuratedPerson,
  categoryIds: Map<string, Types.ObjectId>,
): Promise<Types.ObjectId> {
  const preferences = person.preferences
    .map((name) => categoryIds.get(name))
    .filter((id): id is Types.ObjectId => id !== undefined);
  return User.create({
    username: person.username,
    email: person.email.toLowerCase(),
    password: randomCuratedPassword(),
    first_name: person.first_name,
    last_name: person.last_name,
    birthdate: new Date(person.birthdate),
    address: person.address,
    country: person.country,
    language: person.language,
    profile_img: person.profile_img,
    disabled: true,
    new_user: false,
    preferences,
  }).then((created) => created._id);
}

function createCuratedEvent(
  event: CuratedEvent,
  organizerId: Types.ObjectId,
  categoryId: Types.ObjectId,
): Promise<Types.ObjectId> {
  return Event.create({
    title: event.title,
    description: event.description,
    img: event.img,
    start_date: new Date(event.start_date),
    end_date: new Date(event.end_date),
    location: event.location,
    city: event.city,
    country: event.country,
    latitude: event.latitude,
    longitude: event.longitude,
    category: categoryId,
    createdBy: organizerId,
    min_age: event.min_age,
    max_age: event.max_age,
    min_to_pay: event.min_to_pay,
    total_to_pay: event.total_to_pay,
    link_to_pay: event.link_to_pay,
    deadline_to_pay: event.deadline_to_pay
      ? new Date(event.deadline_to_pay)
      : undefined,
    private: false,
    users: [],
    comments: [],
    ratings: [],
  }).then(async (created) => {
    await User.updateOne(
      { _id: organizerId },
      { $addToSet: { createdEvents: created._id } },
    );
    return created._id;
  });
}

async function seedUsers(
  dryRun: boolean,
  categoryIds: Map<string, Types.ObjectId>,
  counts: UserCounts,
): Promise<Map<string, Types.ObjectId>> {
  const { byUsername, byEmail } = await loadMatchedUsers();
  const userIds = new Map<string, Types.ObjectId>();

  for (const person of curatedPeople) {
    const matched =
      byUsername.get(person.username) ??
      byEmail.get(person.email.toLowerCase());
    if (matched) {
      counts.existing += 1;
      userIds.set(person.username, matched._id);
      if (!matched.disabled) {
        counts.disabled += 1;
        if (!dryRun) {
          await User.updateOne(
            { _id: matched._id },
            { $set: { disabled: true } },
          );
        }
      }
      continue;
    }
    counts.created += 1;
    if (dryRun) continue;
    const userId = await createCuratedUser(person, categoryIds);
    userIds.set(person.username, userId);
  }
  return userIds;
}

async function loadExistingEvents(): Promise<Map<string, ExistingEvent>> {
  const titles = curatedEvents.map((event) => event.title);
  const docs = await Event.find({ title: { $in: titles } }).select(
    "title start_date location createdBy users",
  );
  const events = new Map<string, ExistingEvent>();
  for (const doc of docs) {
    const key = eventKey(doc.title, new Date(doc.start_date), doc.location);
    events.set(key, {
      _id: doc._id,
      createdBy: doc.createdBy,
      users: doc.users ?? [],
    });
  }
  return events;
}

async function resolveEvents(
  dryRun: boolean,
  userIds: Map<string, Types.ObjectId>,
  categoryIds: Map<string, Types.ObjectId>,
  counts: CollectionCounts,
): Promise<ResolvedEvent[]> {
  const existingEvents = await loadExistingEvents();
  const resolved: ResolvedEvent[] = [];

  for (const event of curatedEvents) {
    const key = eventKey(
      event.title,
      new Date(event.start_date),
      event.location,
    );
    const existing = existingEvents.get(key);
    if (existing) {
      counts.existing += 1;
      resolved.push({
        event,
        eventId: existing._id,
        organizerId: existing.createdBy,
        attendeeIds: new Set(existing.users.map(String)),
      });
      continue;
    }

    counts.created += 1;
    if (dryRun) {
      const organizerId = userIds.get(event.createdBy);
      resolved.push({
        event,
        organizerId,
        attendeeIds: new Set(),
      });
      continue;
    }

    const organizerId = userIds.get(event.createdBy);
    if (!organizerId) {
      throw new Error(
        `Curated organizer "${event.createdBy}" not found for event "${event.title}"`,
      );
    }
    const categoryId = categoryIds.get(event.category);
    if (!categoryId) {
      throw new Error(
        `Category "${event.category}" not found for event "${event.title}"`,
      );
    }
    const eventId = await createCuratedEvent(event, organizerId, categoryId);
    resolved.push({
      event,
      eventId,
      organizerId,
      attendeeIds: new Set(),
    });
  }

  return resolved;
}

async function seedComments(
  dryRun: boolean,
  resolved: ResolvedEvent[],
  userIds: Map<string, Types.ObjectId>,
  counts: CollectionCounts,
): Promise<void> {
  const eventIds = resolved
    .map((entry) => entry.eventId)
    .filter((id): id is Types.ObjectId => id !== undefined);
  const existingDocs = eventIds.length
    ? await Comment.find({ event: { $in: eventIds } }).select("event user")
    : [];
  const pairs = new Set<string>();
  for (const doc of existingDocs) {
    if (doc.event && doc.user) pairs.add(pairKey(doc.event, doc.user));
  }

  for (const entry of resolved) {
    for (const comment of entry.event.comments) {
      const userId = userIds.get(comment.username);
      const pair =
        entry.eventId && userId ? pairKey(entry.eventId, userId) : undefined;
      if (pair && pairs.has(pair)) {
        counts.existing += 1;
        continue;
      }
      counts.created += 1;
      if (dryRun) continue;
      if (!entry.eventId || !userId) {
        throw new Error(
          `Cannot create comment for "${comment.username}" on "${entry.event.title}"`,
        );
      }
      const created = await Comment.create({
        text: comment.text,
        user: userId,
        event: entry.eventId,
      });
      await Event.updateOne(
        { _id: entry.eventId },
        { $addToSet: { comments: created._id } },
      );
      pairs.add(pairKey(entry.eventId, userId));
    }
  }
}

async function seedRatings(
  dryRun: boolean,
  resolved: ResolvedEvent[],
  userIds: Map<string, Types.ObjectId>,
  counts: CollectionCounts,
): Promise<void> {
  const eventIds = resolved
    .map((entry) => entry.eventId)
    .filter((id): id is Types.ObjectId => id !== undefined);
  const existingDocs = eventIds.length
    ? await Rating.find({ event: { $in: eventIds } }).select("event ratedBy")
    : [];
  const pairs = new Set<string>();
  for (const doc of existingDocs) {
    if (doc.event && doc.ratedBy) pairs.add(pairKey(doc.event, doc.ratedBy));
  }

  for (const entry of resolved) {
    for (const rating of entry.event.ratings) {
      const userId = userIds.get(rating.username);
      const pair =
        entry.eventId && userId ? pairKey(entry.eventId, userId) : undefined;
      if (pair && pairs.has(pair)) {
        counts.existing += 1;
        continue;
      }
      counts.created += 1;
      if (dryRun) continue;
      if (!entry.eventId || !entry.organizerId || !userId) {
        throw new Error(
          `Cannot create rating for "${rating.username}" on "${entry.event.title}"`,
        );
      }
      const created = await Rating.create({
        ratedBy: userId,
        ratedUser: entry.organizerId,
        event: entry.eventId,
        rating: rating.rating,
      });
      await Event.updateOne(
        { _id: entry.eventId },
        { $addToSet: { ratings: created._id } },
      );
      pairs.add(pairKey(entry.eventId, userId));
    }
  }
}

async function seedAttendees(
  dryRun: boolean,
  resolved: ResolvedEvent[],
  userIds: Map<string, Types.ObjectId>,
  counts: CollectionCounts,
): Promise<void> {
  for (const entry of resolved) {
    for (const username of entry.event.attendees) {
      const userId = userIds.get(username);
      if (userId && entry.attendeeIds.has(String(userId))) {
        counts.existing += 1;
        continue;
      }
      counts.created += 1;
      if (dryRun) continue;
      if (!entry.eventId || !userId) {
        throw new Error(
          `Cannot link attendee "${username}" to "${entry.event.title}"`,
        );
      }
      await Event.updateOne(
        { _id: entry.eventId },
        { $addToSet: { users: userId } },
      );
      await User.updateOne(
        { _id: userId },
        { $addToSet: { events: entry.eventId } },
      );
      entry.attendeeIds.add(String(userId));
    }
  }
}

const BOOLEAN_FLAGS = new Set(["--apply", "--dry-run"]);
const VALUE_FLAGS = new Set(["--uri"]);

export function unknownSeedFlags(argv: string[]): string[] {
  return argv.slice(2).flatMap((arg) => {
    if (!arg.startsWith("--")) return [];
    if (VALUE_FLAGS.has(arg)) return [];
    if (BOOLEAN_FLAGS.has(arg)) return [];
    const flag = arg.split("=")[0];
    if (VALUE_FLAGS.has(flag)) return [];
    return [arg];
  });
}

function printCacheHint(): void {
  printError(
    `events:* cache may still be stale: purge Redis manually, e.g. redis-cli -u "$REDIS_URL" --scan --pattern 'events:*' | xargs -r redis-cli -u "$REDIS_URL" DEL`,
  );
}

function printCacheFailure(): void {
  printError(
    "cache invalidation failed: Redis unavailable or rejected the events:* scan/delete",
  );
  printCacheHint();
}

async function invalidateEventCache(): Promise<boolean> {
  if (!(await ensureCacheConnected())) {
    printCacheFailure();
    return false;
  }
  const cleared = await delPattern("events:*");
  if (!cleared) {
    printCacheFailure();
    return false;
  }
  printLine("cache invalidated pattern=events:*");
  return true;
}

function printCounts(label: string, counts: CollectionCounts): void {
  printLine(`${label} created=${counts.created} existing=${counts.existing}`);
}

function printResult(result: SeedCuratedResult): void {
  printLine(`seed:curated dryRun=${result.dryRun}`);
  printCounts("categories", result.categories);
  printLine(
    `users created=${result.users.created} existing=${result.users.existing} disabled=${result.users.disabled}`,
  );
  printCounts("events", result.events);
  printCounts("comments", result.comments);
  printCounts("ratings", result.ratings);
  printCounts("attendees", result.attendees);
}

export async function seedCurated(
  options: SeedCuratedOptions = {},
): Promise<SeedCuratedResult> {
  const dryRunRequested = options.dryRun ?? false;
  const applyRequested = options.apply ?? false;
  if (applyRequested && dryRunRequested) {
    printError(
      "warning: --dry-run overrides --apply; no changes will be written",
    );
  }
  const dryRun = dryRunRequested || !applyRequested;
  const uri = options.uri ?? process.env.MONGODB_URI ?? DEFAULT_MONGODB_URI;
  printLine(`target db=${databaseNameFromUri(uri) ?? "unknown"}`);
  assertEnvironmentTarget({ ...process.env, MONGODB_URI: uri });

  return withMongoConnection(uri, async () => {
    const result: SeedCuratedResult = {
      dryRun,
      categories: emptyCounts(),
      users: { ...emptyCounts(), disabled: 0 },
      events: emptyCounts(),
      comments: emptyCounts(),
      ratings: emptyCounts(),
      attendees: emptyCounts(),
      cacheInvalidated: false,
    };

    const categoryIds = await ensureCategories(
      curatedCategoryNames(),
      dryRun,
      result.categories,
    );
    const userIds = await seedUsers(dryRun, categoryIds, result.users);
    const resolved = await resolveEvents(
      dryRun,
      userIds,
      categoryIds,
      result.events,
    );
    await seedComments(dryRun, resolved, userIds, result.comments);
    await seedRatings(dryRun, resolved, userIds, result.ratings);
    await seedAttendees(dryRun, resolved, userIds, result.attendees);

    printResult(result);

    if (dryRun) {
      printLine(
        "dry-run: no changes written; re-run with --apply to create the curated dataset",
      );
      return result;
    }

    const totals: SeedCuratedTotals = {
      users: await User.countDocuments(),
      events: await Event.countDocuments(),
      comments: await Comment.countDocuments(),
      ratings: await Rating.countDocuments(),
    };
    result.totals = totals;
    printLine(
      `totals users=${totals.users} events=${totals.events} comments=${totals.comments} ratings=${totals.ratings}`,
    );
    result.cacheInvalidated = await invalidateEventCache();
    return result;
  });
}

export async function main(argv: string[] = process.argv): Promise<void> {
  const unknown = unknownSeedFlags(argv);
  if (unknown.length > 0) {
    printError(`warning: ignoring unknown flags: ${unknown.join(", ")}`);
  }
  try {
    await seedCurated({
      apply: hasFlag("--apply", argv),
      dryRun: hasFlag("--dry-run", argv),
      uri: readOption("--uri", argv),
    });
  } catch (err) {
    printError(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  } finally {
    await disconnectCache();
  }
}

if (require.main === module) {
  void main();
}
