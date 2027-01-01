import "../config/loadEnv";
import { Types } from "mongoose";
import { assertEnvironmentTarget } from "../config/envGuard";
import { Comment, Event, Rating, User } from "../models";
import { seedUsers } from "../seeder/seedUsers";
import { printError, printLine } from "../utils/cli";
import { hasFlag, readOption } from "./cliArgs";
import { DEFAULT_MONGODB_URI, withMongoConnection } from "./mongoConnection";

export interface PurgeFakeOptions {
  apply?: boolean;
  dryRun?: boolean;
  uri?: string;
}

export interface RemainingCounts {
  users: number;
  events: number;
  comments: number;
  ratings: number;
}

export interface PurgeFakeResult {
  dryRun: boolean;
  users: number;
  events: number;
  comments: number;
  ratings: number;
  attendanceLinks: number;
  remaining?: RemainingCounts;
}

function seedUserFilter(): Record<string, unknown> {
  return {
    $or: [
      { username: { $in: seedUsers().map((user) => user.username) } },
      { email: { $in: seedUsers().map((user) => user.email) } },
      {
        $and: [
          { email: { $regex: "@example\\.com$", $options: "i" } },
          { disabled: true },
        ],
      },
    ],
  };
}

async function countAttendanceLinks(
  excludedEventIds: Types.ObjectId[],
  deletedUserIds: Types.ObjectId[],
): Promise<number> {
  if (deletedUserIds.length === 0) return 0;
  const deletedKeys = new Set(deletedUserIds.map((id) => String(id)));
  const events = await Event.find({
    _id: { $nin: excludedEventIds },
    users: { $in: deletedUserIds },
  }).select("users");
  let total = 0;
  for (const event of events) {
    total += event.users.filter((id) => deletedKeys.has(String(id))).length;
  }
  return total;
}

export async function purgeFakeData(
  options: PurgeFakeOptions = {},
): Promise<PurgeFakeResult> {
  const dryRunRequested = options.dryRun ?? false;
  const applyRequested = options.apply ?? false;
  if (applyRequested && dryRunRequested) {
    printError(
      "warning: --dry-run overrides --apply; no changes will be written",
    );
  }
  const dryRun = dryRunRequested || !applyRequested;
  const uri = options.uri ?? process.env.MONGODB_URI ?? DEFAULT_MONGODB_URI;
  const env: NodeJS.ProcessEnv = { ...process.env, MONGODB_URI: uri };
  assertEnvironmentTarget(env);
  if (
    !dryRun &&
    env.NODE_ENV === "production" &&
    env.ALLOW_PURGE_FAKE !== "1"
  ) {
    throw new Error(
      "Refusing to purge in production without ALLOW_PURGE_FAKE=1 (set the variable to exactly 1)",
    );
  }

  return withMongoConnection(uri, async () => {
    const seedUserDocs =
      await User.find(seedUserFilter()).select("_id username email");
    const seedUserIds = seedUserDocs.map((user) => user._id);

    for (const user of [...seedUserDocs].sort((a, b) =>
      a.username.localeCompare(b.username),
    )) {
      printLine(`seed user username=${user.username} email=${user.email}`);
    }

    const seedEventDocs = await Event.find({
      createdBy: { $in: seedUserIds },
    }).select("_id");
    const seedEventIds = seedEventDocs.map((event) => event._id);

    const seedCommentDocs = await Comment.find({
      $or: [{ user: { $in: seedUserIds } }, { event: { $in: seedEventIds } }],
    }).select("_id");
    const seedCommentIds = seedCommentDocs.map((comment) => comment._id);

    const seedRatingDocs = await Rating.find({
      $or: [
        { ratedBy: { $in: seedUserIds } },
        { ratedUser: { $in: seedUserIds } },
        { event: { $in: seedEventIds } },
      ],
    }).select("_id");
    const seedRatingIds = seedRatingDocs.map((rating) => rating._id);

    const attendanceLinks = await countAttendanceLinks(
      seedEventIds,
      seedUserIds,
    );

    const result: PurgeFakeResult = {
      dryRun,
      users: seedUserIds.length,
      events: seedEventIds.length,
      comments: seedCommentIds.length,
      ratings: seedRatingIds.length,
      attendanceLinks,
    };

    printLine(
      `purge dryRun=${result.dryRun} users=${result.users} events=${result.events} comments=${result.comments} ratings=${result.ratings} attendanceLinks=${result.attendanceLinks}`,
    );

    if (dryRun) {
      printLine(
        "dry-run: no changes written; re-run with --apply to delete (ALLOW_PURGE_FAKE=1 in production)",
      );
      return result;
    }

    await User.deleteMany({ _id: { $in: seedUserIds } });
    await Event.deleteMany({ _id: { $in: seedEventIds } });
    await Comment.deleteMany({ _id: { $in: seedCommentIds } });
    await Rating.deleteMany({ _id: { $in: seedRatingIds } });

    await Event.updateMany(
      {},
      {
        $pull: {
          users: { $in: seedUserIds },
          comments: { $in: seedCommentIds },
          ratings: { $in: seedRatingIds },
        },
      },
    );
    await User.updateMany(
      {},
      {
        $pull: {
          friends: { $in: seedUserIds },
          events: { $in: seedEventIds },
          createdEvents: { $in: seedEventIds },
        },
      },
    );

    const remaining: RemainingCounts = {
      users: await User.countDocuments(),
      events: await Event.countDocuments(),
      comments: await Comment.countDocuments(),
      ratings: await Rating.countDocuments(),
    };
    result.remaining = remaining;

    printLine(
      `remaining users=${remaining.users} events=${remaining.events} comments=${remaining.comments} ratings=${remaining.ratings}`,
    );

    return result;
  });
}

async function main(): Promise<void> {
  try {
    await purgeFakeData({
      apply: hasFlag("--apply"),
      dryRun: hasFlag("--dry-run"),
      uri: readOption("--uri"),
    });
  } catch (err) {
    printError(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}

if (require.main === module) {
  void main();
}
