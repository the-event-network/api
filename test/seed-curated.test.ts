import request from "supertest";
import { Types } from "mongoose";
import { createApp } from "../src/app";
import { delPattern, getOrSet } from "../src/cache";
import redisClient from "../src/cache/client";
import { disconnectCache, ensureCacheConnected } from "../src/cache/connection";
import { generateToken } from "../src/config/tokens";
import { Category, Comment, Event, Rating, User } from "../src/models";
import { curatedEvents, curatedPeople } from "../src/seeder/curated";
import {
  main as seedCuratedMain,
  seedCurated,
  SeedCuratedResult,
  unknownSeedFlags,
} from "../src/scripts/seed-curated";
import { clearTestDb, closeTestDb, connectTestDb } from "./helpers/db";
import {
  bearer,
  createCategory,
  createTestEvent,
  createUser,
} from "./helpers/factories";
import FakeRedis, { fakeRedisKeys } from "./helpers/fakeRedis";
import { captureStderr, captureStdout } from "./helpers/stdout";

function totalComments(): number {
  return curatedEvents.reduce((sum, event) => sum + event.comments.length, 0);
}

function totalRatings(): number {
  return curatedEvents.reduce((sum, event) => sum + event.ratings.length, 0);
}

function totalAttendees(): number {
  return curatedEvents.reduce((sum, event) => sum + event.attendees.length, 0);
}

async function applyCurated(): Promise<{
  result: SeedCuratedResult;
  output: string;
}> {
  const captured = captureStdout();
  try {
    const result = await seedCurated({ apply: true });
    return { result, output: captured.text() };
  } finally {
    captured.restore();
  }
}

describe("seed:curated", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterEach(() => {
    redisClient.status = "ready";
  });

  it("applies the curated dataset with consistent documents and references", async () => {
    const { result, output } = await applyCurated();

    expect(result.dryRun).toBe(false);
    expect(result.categories.created).toBeGreaterThan(0);
    expect(result.users.created).toBe(curatedPeople.length);
    expect(result.users.existing).toBe(0);
    expect(result.events.created).toBe(curatedEvents.length);
    expect(result.events.existing).toBe(0);
    expect(result.comments.created).toBe(totalComments());
    expect(result.ratings.created).toBe(totalRatings());
    expect(result.attendees.created).toBe(totalAttendees());
    expect(result.cacheInvalidated).toBe(true);

    expect(await User.countDocuments()).toBe(curatedPeople.length);
    expect(await Event.countDocuments()).toBe(curatedEvents.length);
    expect(await Comment.countDocuments()).toBe(totalComments());
    expect(await Rating.countDocuments()).toBe(totalRatings());
    expect(await Category.countDocuments()).toBe(result.categories.created);

    expect(result.totals).toEqual({
      users: curatedPeople.length,
      events: curatedEvents.length,
      comments: totalComments(),
      ratings: totalRatings(),
    });

    expect(output).toContain("target db=eventnetwork");
    expect(output).toContain("seed:curated dryRun=false");
    expect(output).toContain(
      `users created=${curatedPeople.length} existing=0`,
    );
    expect(output).toContain(
      `events created=${curatedEvents.length} existing=0`,
    );
    expect(output).toContain(`comments created=${totalComments()} existing=0`);
    expect(output).toContain(`ratings created=${totalRatings()} existing=0`);
    expect(output).toContain(
      `attendees created=${totalAttendees()} existing=0`,
    );
    expect(output).toContain(
      `totals users=${curatedPeople.length} events=${curatedEvents.length} comments=${totalComments()} ratings=${totalRatings()}`,
    );
    expect(output).not.toContain("password");
    expect(output).not.toContain("$2b$");

    const storedUsers = await User.find().select("+password +salt");
    for (const user of storedUsers) {
      expect(user.disabled).toBe(true);
      expect(user.email.toLowerCase()).not.toContain("@example.com");
      expect(user.password).toMatch(/^\$2[aby]\$/);
      expect(user.password).not.toContain("Cur-");
      expect(user.salt).toBeTruthy();
      expect(user.first_name).toBeTruthy();
      expect(user.last_name).toBeTruthy();
    }

    const first = curatedEvents[0];
    const event = await Event.findOne({ title: first.title });
    expect(event).not.toBeNull();
    if (!event) return;
    const organizer = await User.findOne({ username: first.createdBy });
    const category = await Category.findOne({ name: first.category });
    expect(String(event.createdBy)).toBe(String(organizer?._id));
    expect(String(event.category)).toBe(String(category?._id));
    expect(event.country).toBe(first.country);
    expect(event.city).toBe(first.city);
    expect(event.latitude).toBe(first.latitude);
    expect(event.longitude).toBe(first.longitude);
    expect(event.img).toBe(first.img);
    expect(event.private).toBe(false);
    expect(event.users).toHaveLength(first.attendees.length);
    expect(event.comments).toHaveLength(first.comments.length);
    expect(event.ratings).toHaveLength(first.ratings.length);

    expect(organizer?.createdEvents.map(String)).toContain(String(event._id));

    const attendee = await User.findOne({ username: first.attendees[0] });
    expect(event.users.map(String)).toContain(String(attendee?._id));
    expect(attendee?.events.map(String)).toContain(String(event._id));

    const comment = await Comment.findById(event.comments[0]);
    expect(String(comment?.event)).toBe(String(event._id));
    expect(first.comments.map((entry) => entry.text)).toContain(comment?.text);
    const commenter = await User.findById(comment?.user);
    expect(first.comments.map((entry) => entry.username)).toContain(
      commenter?.username,
    );

    const rating = await Rating.findById(event.ratings[0]);
    expect(String(rating?.event)).toBe(String(event._id));
    expect(String(rating?.ratedUser)).toBe(String(organizer?._id));
    expect(rating?.rating).toBeGreaterThanOrEqual(1);
    expect(rating?.rating).toBeLessThanOrEqual(5);
    const rater = await User.findById(rating?.ratedBy);
    expect(first.ratings.map((entry) => entry.username)).toContain(
      rater?.username,
    );
  });

  it("seeds US curated events with linked organizer, attendees, comments and ratings", async () => {
    const usEvents = curatedEvents.filter((event) => event.country === "US");
    expect(usEvents.length).toBeGreaterThanOrEqual(6);

    const { result } = await applyCurated();
    expect(result.events.created).toBe(curatedEvents.length);

    const target = usEvents[0];
    const event = await Event.findOne({ title: target.title });
    expect(event).not.toBeNull();
    if (!event) return;

    expect(event.country).toBe("US");
    expect(event.city).toBe(target.city);
    expect(event.users).toHaveLength(target.attendees.length);

    const organizer = await User.findOne({ username: target.createdBy });
    expect(organizer?.country).toBe("US");
    expect(organizer?.language).toBe("en");
    expect(String(event.createdBy)).toBe(String(organizer?._id));

    const attendees = await User.find({
      username: { $in: target.attendees },
    });
    expect(attendees).toHaveLength(target.attendees.length);
    for (const attendee of attendees) {
      expect(event.users.map(String)).toContain(String(attendee._id));
      expect(attendee.events.map(String)).toContain(String(event._id));
    }

    const comments = await Comment.find({ event: event._id });
    expect(comments).toHaveLength(target.comments.length);
    for (const comment of comments) {
      const author = await User.findById(comment.user);
      expect(target.comments.map((entry) => entry.username)).toContain(
        author?.username,
      );
      expect(target.attendees).toContain(author?.username);
    }

    const ratings = await Rating.find({ event: event._id });
    expect(ratings).toHaveLength(target.ratings.length);
    for (const rating of ratings) {
      const rater = await User.findById(rating.ratedBy);
      expect(target.ratings.map((entry) => entry.username)).toContain(
        rater?.username,
      );
      expect(String(rating.ratedUser)).toBe(String(organizer?._id));
    }
  });

  it("is idempotent on a second apply and keeps curated users disabled", async () => {
    await applyCurated();
    const totalsAfterFirst = {
      users: await User.countDocuments(),
      events: await Event.countDocuments(),
      comments: await Comment.countDocuments(),
      ratings: await Rating.countDocuments(),
      categories: await Category.countDocuments(),
    };
    const eventIds = (await Event.find().select("_id")).map((doc) =>
      String(doc._id),
    );
    const userIds = (await User.find().select("_id")).map((doc) =>
      String(doc._id),
    );

    const { result, output } = await applyCurated();

    expect(result.users.created).toBe(0);
    expect(result.users.existing).toBe(curatedPeople.length);
    expect(result.users.disabled).toBe(0);
    expect(result.events.created).toBe(0);
    expect(result.events.existing).toBe(curatedEvents.length);
    expect(result.comments.created).toBe(0);
    expect(result.comments.existing).toBe(totalComments());
    expect(result.ratings.created).toBe(0);
    expect(result.ratings.existing).toBe(totalRatings());
    expect(result.attendees.created).toBe(0);
    expect(result.attendees.existing).toBe(totalAttendees());
    expect(result.categories.created).toBe(0);
    expect(output).toContain("seed:curated dryRun=false");
    expect(output).toContain("users created=0 existing=");

    expect(await User.countDocuments()).toBe(totalsAfterFirst.users);
    expect(await Event.countDocuments()).toBe(totalsAfterFirst.events);
    expect(await Comment.countDocuments()).toBe(totalsAfterFirst.comments);
    expect(await Rating.countDocuments()).toBe(totalsAfterFirst.ratings);
    expect(await Category.countDocuments()).toBe(totalsAfterFirst.categories);
    expect(
      (await Event.find().select("_id")).map((doc) => String(doc._id)).sort(),
    ).toEqual(eventIds.sort());
    expect(
      (await User.find().select("_id")).map((doc) => String(doc._id)).sort(),
    ).toEqual(userIds.sort());

    const stillDisabled = await User.countDocuments({ disabled: true });
    expect(stillDisabled).toBe(curatedPeople.length);

    const firstEvent = await Event.findOne({
      title: curatedEvents[0].title,
    });
    expect(firstEvent?.users).toHaveLength(curatedEvents[0].attendees.length);
    expect(firstEvent?.comments).toHaveLength(curatedEvents[0].comments.length);
    expect(firstEvent?.ratings).toHaveLength(curatedEvents[0].ratings.length);
  });

  it("re-disables a curated account that was enabled manually", async () => {
    await applyCurated();
    const curated = await User.findOne({
      username: curatedPeople[0].username,
    });
    await User.updateOne({ _id: curated?._id }, { $set: { disabled: false } });

    const { result } = await applyCurated();

    expect(result.users.disabled).toBe(1);
    expect(result.users.created).toBe(0);
    const stored = await User.findById(curated?._id);
    expect(stored?.disabled).toBe(true);
    expect(await User.countDocuments()).toBe(curatedPeople.length);
  });

  it("writes nothing during a dry-run and reports what would change", async () => {
    const { result, output } = await applyCurated();
    expect(result.dryRun).toBe(false);

    await clearTestDb();

    const emptyRun = await seedCurated({ dryRun: true });
    expect(emptyRun.dryRun).toBe(true);
    expect(emptyRun.users.created).toBe(curatedPeople.length);
    expect(emptyRun.events.created).toBe(curatedEvents.length);
    expect(emptyRun.comments.created).toBe(totalComments());
    expect(emptyRun.ratings.created).toBe(totalRatings());
    expect(emptyRun.attendees.created).toBe(totalAttendees());
    expect(emptyRun.totals).toBeUndefined();
    expect(emptyRun.cacheInvalidated).toBe(false);
    expect(await User.countDocuments()).toBe(0);
    expect(await Event.countDocuments()).toBe(0);
    expect(await Comment.countDocuments()).toBe(0);
    expect(await Rating.countDocuments()).toBe(0);
    expect(await Category.countDocuments()).toBe(0);

    const { result: applied } = await applyCurated();
    expect(applied.users.created).toBe(curatedPeople.length);

    const captured = captureStdout();
    let dryAfterApply: SeedCuratedResult;
    try {
      dryAfterApply = await seedCurated({ dryRun: true });
    } finally {
      captured.restore();
    }
    expect(dryAfterApply.dryRun).toBe(true);
    expect(dryAfterApply.users.created).toBe(0);
    expect(dryAfterApply.users.existing).toBe(curatedPeople.length);
    expect(dryAfterApply.events.created).toBe(0);
    expect(dryAfterApply.events.existing).toBe(curatedEvents.length);
    expect(dryAfterApply.comments.created).toBe(0);
    expect(dryAfterApply.ratings.created).toBe(0);
    expect(dryAfterApply.attendees.created).toBe(0);
    expect(captured.text()).toContain("dry-run: no changes written");
    expect(await User.countDocuments()).toBe(curatedPeople.length);
    expect(await Event.countDocuments()).toBe(curatedEvents.length);
    expect(output).toContain("seed:curated dryRun=false");
  });

  it("lets --dry-run override --apply with a warning", async () => {
    const out = captureStdout();
    const err = captureStderr();
    let result: SeedCuratedResult;
    try {
      result = await seedCurated({ apply: true, dryRun: true });
    } finally {
      out.restore();
      err.restore();
    }

    expect(result.dryRun).toBe(true);
    expect(err.text()).toContain("--dry-run overrides --apply");
    expect(await User.countDocuments()).toBe(0);
    expect(await Event.countDocuments()).toBe(0);
  });

  it("rejects curated accounts at login and with their tokens", async () => {
    await applyCurated();
    const app = createApp();
    const person = curatedPeople[0];
    const stored = await User.findOne({ username: person.username });

    const login = await request(app)
      .post("/api/auth/login")
      .send({ username: person.username, password: "Password1!" });
    expect(login.status).toBe(401);
    expect(login.body).toEqual({ message: "Invalid username or password" });

    const secondLogin = await request(app)
      .post("/api/auth/login")
      .send({ username: person.username, password: person.email });
    expect(secondLogin.status).toBe(401);

    const token = generateToken({
      _id: String(stored?._id),
      username: person.username,
      country: person.country,
    });
    const me = await request(app).get("/api/users/me").set(bearer(token));
    expect(me.status).toBe(401);
    expect(me.body).toEqual({ message: "Unauthorized" });
  });

  it("keeps unrelated data and never drops existing collections", async () => {
    const realUser = await createUser({
      username: "organizadorreal",
      email: "organizador.real@gmail.com",
    });
    const customCategory = await createCategory("Custom Category");
    const realEvent = await createTestEvent({
      title: "Evento real",
      createdBy: String(realUser.user._id),
      country: "AR",
    });
    const realComment = await Comment.create({
      text: "Comentario real",
      user: new Types.ObjectId(realUser.user._id),
      event: new Types.ObjectId(realEvent._id),
    });
    await Event.updateOne(
      { _id: realEvent._id },
      { $addToSet: { comments: realComment._id } },
    );

    const { result } = await applyCurated();

    expect(result.users.created).toBe(curatedPeople.length);
    expect(await User.countDocuments()).toBe(curatedPeople.length + 1);
    expect(await Event.countDocuments()).toBe(curatedEvents.length + 1);
    expect(await Comment.countDocuments()).toBe(totalComments() + 1);
    expect(await Category.countDocuments()).toBe(result.categories.created + 1);
    expect(await User.findById(realUser.user._id)).not.toBeNull();
    expect(await Event.findById(realEvent._id)).not.toBeNull();
    expect(await Comment.findById(realComment._id)).not.toBeNull();
    expect(await Category.findById(customCategory._id)).not.toBeNull();

    const kept = await Event.findById(realEvent._id);
    expect(kept?.comments.map(String)).toEqual([String(realComment._id)]);
    const keptUser = await User.findById(realUser.user._id);
    expect(keptUser?.disabled).toBe(false);
  });

  it("reuses an existing event with the same title, start date and location", async () => {
    const owner = await createUser();
    const target = curatedEvents[0];
    const preExisting = await createTestEvent({
      title: target.title,
      start_date: new Date(target.start_date),
      end_date: new Date(target.end_date),
      location: target.location,
      createdBy: String(owner.user._id),
      country: target.country,
      city: target.city,
      latitude: target.latitude,
      longitude: target.longitude,
    });

    const { result } = await applyCurated();

    expect(result.events.created).toBe(curatedEvents.length - 1);
    expect(result.events.existing).toBe(1);
    expect(await Event.countDocuments()).toBe(curatedEvents.length);
    expect(
      await Event.countDocuments({
        title: target.title,
        location: target.location,
      }),
    ).toBe(1);

    const stored = await Event.findById(preExisting._id);
    expect(stored?.users).toHaveLength(target.attendees.length);
    expect(stored?.comments).toHaveLength(target.comments.length);
    expect(stored?.ratings).toHaveLength(target.ratings.length);
    expect(String(stored?.createdBy)).toBe(String(owner.user._id));

    const ratings = await Rating.find({ event: preExisting._id });
    for (const rating of ratings) {
      expect(String(rating.ratedUser)).toBe(String(owner.user._id));
    }

    const { result: secondRun } = await applyCurated();
    expect(secondRun.events.created).toBe(0);
    expect(secondRun.events.existing).toBe(curatedEvents.length);
    expect(secondRun.comments.created).toBe(0);
    expect(secondRun.ratings.created).toBe(0);
    expect(secondRun.attendees.created).toBe(0);
  });

  it("invalidates events:* cache entries on apply but not on dry-run", async () => {
    expect(await delPattern("events:none:*")).toBe(true);
    await getOrSet("events:list:feed", 60, async () => ({ stale: true }));
    await getOrSet("events:detail:123", 60, async () => ({ stale: true }));
    await getOrSet("other:key", 60, async () => ({ keep: true }));

    const { result } = await applyCurated();

    expect(result.cacheInvalidated).toBe(true);
    const keys = fakeRedisKeys();
    expect(keys).toContain("other:key");
    expect(keys.some((key) => key.startsWith("events:"))).toBe(false);

    await getOrSet("events:list:feed", 60, async () => ({ stale: true }));
    await seedCurated({ dryRun: true });
    expect(fakeRedisKeys()).toContain("events:list:feed");
  });

  it("warns about unknown flags instead of silently ignoring them", () => {
    expect(
      unknownSeedFlags([
        "node",
        "seed-curated",
        "--apply",
        "--dry-run",
        "--uri",
      ]),
    ).toEqual([]);
    expect(
      unknownSeedFlags([
        "node",
        "seed-curated",
        "--apply",
        "--uri=mongodb://host/eventnetwork",
      ]),
    ).toEqual([]);
    expect(
      unknownSeedFlags([
        "node",
        "seed-curated",
        "--aply",
        "--dry-run",
        "--forze",
      ]),
    ).toEqual(["--aply", "--forze"]);
    expect(
      unknownSeedFlags(["node", "seed-curated", "--apply=true", "--dry-run=1"]),
    ).toEqual(["--apply=true", "--dry-run=1"]);
  });

  it("completes the seed and reports counts when Redis fails", async () => {
    jest
      .spyOn(FakeRedis.prototype, "scan")
      .mockRejectedValue(new Error("redis down"));
    const out = captureStdout();
    const err = captureStderr();
    let result: SeedCuratedResult;
    try {
      result = await seedCurated({ apply: true });
    } finally {
      out.restore();
      err.restore();
    }

    expect(result.users.created).toBe(curatedPeople.length);
    expect(result.events.created).toBe(curatedEvents.length);
    expect(result.cacheInvalidated).toBe(false);
    expect(result.totals).toEqual({
      users: curatedPeople.length,
      events: curatedEvents.length,
      comments: totalComments(),
      ratings: totalRatings(),
    });
    expect(out.text()).toContain(
      `totals users=${curatedPeople.length} events=${curatedEvents.length}`,
    );
    expect(out.text()).not.toContain("cache invalidated pattern=events:*");
    expect(err.text()).toContain("cache invalidation failed");
    expect(err.text()).toContain("events:*");
    expect(err.text()).toContain("redis-cli");
    expect(await Event.countDocuments()).toBe(curatedEvents.length);
  });

  it("refuses to run staging against a non-staging database before connecting", async () => {
    const previousEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "staging";
    const out = captureStdout();
    try {
      await expect(
        seedCurated({
          apply: true,
          uri: "mongodb://127.0.0.1:1/eventnetwork",
        }),
      ).rejects.toThrow("requires a database name ending in _staging");
    } finally {
      out.restore();
      process.env.NODE_ENV = previousEnv;
    }
    expect(out.text()).toContain("target db=eventnetwork");
    expect(await User.countDocuments()).toBe(0);
  });

  it("connects the cache client before scanning events:* on apply", async () => {
    redisClient.status = "wait";
    const calls: string[] = [];
    const connectSpy = jest
      .spyOn(FakeRedis.prototype, "connect")
      .mockImplementation(async () => {
        calls.push("connect");
        redisClient.status = "ready";
      });
    const scanSpy = jest
      .spyOn(FakeRedis.prototype, "scan")
      .mockImplementation(async () => {
        calls.push("scan");
        return ["0", []];
      });

    const { result } = await applyCurated();

    expect(result.cacheInvalidated).toBe(true);
    expect(connectSpy).toHaveBeenCalledTimes(1);
    expect(scanSpy).toHaveBeenCalled();
    expect(calls.indexOf("connect")).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf("scan")).toBeGreaterThan(calls.indexOf("connect"));
  });

  it("does not reconnect when the cache client is already ready", async () => {
    redisClient.status = "ready";
    const connectSpy = jest.spyOn(FakeRedis.prototype, "connect");
    const scanSpy = jest.spyOn(FakeRedis.prototype, "scan");

    const { result } = await applyCurated();

    expect(result.cacheInvalidated).toBe(true);
    expect(connectSpy).not.toHaveBeenCalled();
    expect(scanSpy).toHaveBeenCalled();
  });

  it("awaits an in-flight connection instead of starting a parallel one", async () => {
    redisClient.status = "connecting";
    const connectSpy = jest.spyOn(FakeRedis.prototype, "connect");
    const pending = ensureCacheConnected();
    setImmediate(() => {
      redisClient.status = "ready";
      redisClient.emit("ready");
    });

    await expect(pending).resolves.toBe(true);
    expect(connectSpy).not.toHaveBeenCalled();
  });

  it("treats a reconnecting cache client as not ready", async () => {
    redisClient.status = "reconnecting";
    const connectSpy = jest.spyOn(FakeRedis.prototype, "connect");
    const scanSpy = jest.spyOn(FakeRedis.prototype, "scan");
    const out = captureStdout();
    const err = captureStderr();
    let result: SeedCuratedResult;
    try {
      result = await seedCurated({ apply: true });
    } finally {
      out.restore();
      err.restore();
    }

    expect(result.cacheInvalidated).toBe(false);
    expect(connectSpy).not.toHaveBeenCalled();
    expect(scanSpy).not.toHaveBeenCalled();
    expect(err.text()).toContain("cache invalidation failed");
    expect(err.text()).toContain("events:* cache may still be stale");
    expect(err.text()).toContain("redis-cli");
  });

  it("reports counts and the hint without throwing when the cache connect fails", async () => {
    redisClient.status = "wait";
    const connectSpy = jest
      .spyOn(FakeRedis.prototype, "connect")
      .mockRejectedValue(new Error("redis down"));
    const scanSpy = jest.spyOn(FakeRedis.prototype, "scan");
    const out = captureStdout();
    const err = captureStderr();
    let result: SeedCuratedResult;
    try {
      result = await seedCurated({ apply: true });
    } finally {
      out.restore();
      err.restore();
    }

    expect(connectSpy).toHaveBeenCalledTimes(1);
    expect(scanSpy).not.toHaveBeenCalled();
    expect(result.cacheInvalidated).toBe(false);
    expect(result.users.created).toBe(curatedPeople.length);
    expect(result.events.created).toBe(curatedEvents.length);
    expect(result.totals).toEqual({
      users: curatedPeople.length,
      events: curatedEvents.length,
      comments: totalComments(),
      ratings: totalRatings(),
    });
    expect(out.text()).toContain(
      `totals users=${curatedPeople.length} events=${curatedEvents.length}`,
    );
    expect(out.text()).not.toContain("cache invalidated pattern=events:*");
    expect(err.text()).toContain(
      "cache invalidation failed: Redis unavailable or rejected the events:* scan/delete",
    );
    expect(err.text()).toContain("events:* cache may still be stale");
    expect(err.text()).toContain("redis-cli");
    expect(await Event.countDocuments()).toBe(curatedEvents.length);
  });

  it("disconnects the cache client idempotently without throwing", async () => {
    const disconnectSpy = jest.spyOn(FakeRedis.prototype, "disconnect");

    redisClient.status = "wait";
    await disconnectCache();
    expect(disconnectSpy).not.toHaveBeenCalled();

    redisClient.status = "end";
    await disconnectCache();
    expect(disconnectSpy).not.toHaveBeenCalled();

    redisClient.status = "connecting";
    await disconnectCache();
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
    expect(redisClient.status).toBe("end");
  });

  it("disconnects the cache client after CLI --apply finishes", async () => {
    redisClient.status = "wait";
    const out = captureStdout();
    try {
      await seedCuratedMain(["node", "seed-curated", "--apply"]);
    } finally {
      out.restore();
    }

    expect(redisClient.status).toBe("end");
    expect(out.text()).toContain("seed:curated dryRun=false");
    expect(out.text()).toContain("cache invalidated pattern=events:*");
    expect(out.text()).toContain(
      `totals users=${curatedPeople.length} events=${curatedEvents.length}`,
    );
  });

  it("never connects or disconnects the cache client for CLI --dry-run", async () => {
    redisClient.status = "wait";
    const connectSpy = jest.spyOn(FakeRedis.prototype, "connect");
    const disconnectSpy = jest.spyOn(FakeRedis.prototype, "disconnect");
    const out = captureStdout();
    try {
      await seedCuratedMain(["node", "seed-curated", "--dry-run"]);
    } finally {
      out.restore();
    }

    expect(connectSpy).not.toHaveBeenCalled();
    expect(disconnectSpy).not.toHaveBeenCalled();
    expect(redisClient.status).toBe("wait");
    expect(out.text()).toContain("dry-run: no changes written");
  });

  it("exits with code 1 on a CLI seed error without touching the cache client", async () => {
    redisClient.status = "wait";
    const connectSpy = jest.spyOn(FakeRedis.prototype, "connect");
    const disconnectSpy = jest.spyOn(FakeRedis.prototype, "disconnect");
    const previousEnv = process.env.NODE_ENV;
    const previousExitCode = process.exitCode;
    process.env.NODE_ENV = "staging";
    const out = captureStdout();
    const err = captureStderr();
    try {
      await seedCuratedMain([
        "node",
        "seed-curated",
        "--apply",
        "--uri",
        "mongodb://127.0.0.1:1/eventnetwork",
      ]);
      expect(process.exitCode).toBe(1);
    } finally {
      out.restore();
      err.restore();
      process.env.NODE_ENV = previousEnv;
      process.exitCode = previousExitCode;
    }

    expect(connectSpy).not.toHaveBeenCalled();
    expect(disconnectSpy).not.toHaveBeenCalled();
    expect(redisClient.status).toBe("wait");
    expect(err.text()).toContain("requires a database name ending in _staging");
  });
});
