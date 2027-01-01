import { Types } from "mongoose";
import { purgeFakeData, PurgeFakeResult } from "../src/scripts/purge-fake-data";
import { Category, Comment, Event, Rating, User } from "../src/models";
import { clearTestDb, closeTestDb, connectTestDb } from "./helpers/db";
import {
  createCategory,
  createTestEvent,
  createUser,
} from "./helpers/factories";
import { captureStderr, captureStdout } from "./helpers/stdout";

interface PurgeFixture {
  seedUserId: Types.ObjectId;
  exampleDisabledId: Types.ObjectId;
  exampleActiveId: Types.ObjectId;
  realUserId: Types.ObjectId;
  seedEventId: Types.ObjectId;
  realEventId: Types.ObjectId;
  seedCommentId: Types.ObjectId;
  commentOnSeedEventId: Types.ObjectId;
  realCommentId: Types.ObjectId;
  seedRatingId: Types.ObjectId;
  ratingOnSeedEventId: Types.ObjectId;
  realRatingId: Types.ObjectId;
  customCategoryId: Types.ObjectId;
}

async function buildFixture(): Promise<PurgeFixture> {
  const seedUser = await createUser({
    username: "johndoe",
    email: "johndoe@example.com",
    password: "Jd-123456",
  });
  const exampleDisabled = await createUser({
    username: "listed_example_off",
    email: "listed_example_off@example.com",
    disabled: true,
  });
  const exampleActive = await createUser({
    username: "unlisted_example_on",
    email: "unlisted_example_on@example.com",
  });
  const realUser = await createUser({
    username: "realperson",
    email: "realperson@real-domain.com",
  });

  await createCategory("Technology");
  const customCategory = await createCategory("Custom Cat");

  const seedEvent = await createTestEvent({
    title: "Seed Event",
    createdBy: seedUser.user._id,
  });
  const realEvent = await createTestEvent({
    title: "Real Event",
    createdBy: realUser.user._id,
  });

  const seedComment = await Comment.create({
    text: "seed comment",
    user: new Types.ObjectId(seedUser.user._id),
    event: new Types.ObjectId(realEvent._id),
  });
  const commentOnSeedEvent = await Comment.create({
    text: "real user on seed event",
    user: new Types.ObjectId(realUser.user._id),
    event: new Types.ObjectId(seedEvent._id),
  });
  const realComment = await Comment.create({
    text: "real comment",
    user: new Types.ObjectId(realUser.user._id),
    event: new Types.ObjectId(realEvent._id),
  });

  const seedRating = await Rating.create({
    ratedBy: new Types.ObjectId(seedUser.user._id),
    ratedUser: new Types.ObjectId(realUser.user._id),
    event: new Types.ObjectId(realEvent._id),
    rating: 4,
  });
  const ratingOnSeedEvent = await Rating.create({
    ratedBy: new Types.ObjectId(realUser.user._id),
    ratedUser: new Types.ObjectId(seedUser.user._id),
    event: new Types.ObjectId(seedEvent._id),
    rating: 3,
  });
  const realRating = await Rating.create({
    ratedBy: new Types.ObjectId(realUser.user._id),
    ratedUser: new Types.ObjectId(realUser.user._id),
    event: new Types.ObjectId(realEvent._id),
    rating: 5,
  });

  await Event.updateOne(
    { _id: seedEvent._id },
    {
      $set: {
        users: [
          new Types.ObjectId(realUser.user._id),
          new Types.ObjectId(exampleDisabled.user._id),
        ],
        comments: [commentOnSeedEvent._id],
        ratings: [ratingOnSeedEvent._id],
      },
    },
  );
  await Event.updateOne(
    { _id: realEvent._id },
    {
      $set: {
        users: [
          new Types.ObjectId(seedUser.user._id),
          new Types.ObjectId(realUser.user._id),
        ],
        comments: [seedComment._id, realComment._id],
        ratings: [seedRating._id, realRating._id],
      },
    },
  );
  await User.updateOne(
    { _id: seedUser.user._id },
    {
      $set: {
        events: [
          new Types.ObjectId(seedEvent._id),
          new Types.ObjectId(realEvent._id),
        ],
        createdEvents: [new Types.ObjectId(seedEvent._id)],
      },
    },
  );
  await User.updateOne(
    { _id: realUser.user._id },
    {
      $set: {
        friends: [
          new Types.ObjectId(seedUser.user._id),
          new Types.ObjectId(exampleDisabled.user._id),
        ],
        events: [
          new Types.ObjectId(seedEvent._id),
          new Types.ObjectId(realEvent._id),
        ],
        createdEvents: [new Types.ObjectId(realEvent._id)],
      },
    },
  );

  return {
    seedUserId: new Types.ObjectId(seedUser.user._id),
    exampleDisabledId: new Types.ObjectId(exampleDisabled.user._id),
    exampleActiveId: new Types.ObjectId(exampleActive.user._id),
    realUserId: new Types.ObjectId(realUser.user._id),
    seedEventId: new Types.ObjectId(seedEvent._id),
    realEventId: new Types.ObjectId(realEvent._id),
    seedCommentId: seedComment._id,
    commentOnSeedEventId: commentOnSeedEvent._id,
    realCommentId: realComment._id,
    seedRatingId: seedRating._id,
    ratingOnSeedEventId: ratingOnSeedEvent._id,
    realRatingId: realRating._id,
    customCategoryId: new Types.ObjectId(String(customCategory._id)),
  };
}

describe("db:purge-fake", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it("is dry-run by default with zero writes and lists matched seed users", async () => {
    const fixture = await buildFixture();
    const captured = captureStdout();
    let result: PurgeFakeResult;
    try {
      result = await purgeFakeData();
    } finally {
      captured.restore();
    }

    expect(result).toEqual({
      dryRun: true,
      users: 2,
      events: 1,
      comments: 2,
      ratings: 2,
      attendanceLinks: 1,
    });
    expect(result.remaining).toBeUndefined();
    const output = captured.text();
    expect(output).toContain(
      "seed user username=johndoe email=johndoe@example.com",
    );
    expect(output).toContain(
      "seed user username=listed_example_off email=listed_example_off@example.com",
    );
    expect(output).not.toContain("unlisted_example_on");
    expect(output).not.toContain("realperson@real-domain.com");
    expect(output).toContain(
      "purge dryRun=true users=2 events=1 comments=2 ratings=2 attendanceLinks=1",
    );
    expect(output).toContain("dry-run: no changes written");
    expect(output).toContain("re-run with --apply to delete");
    expect(await User.countDocuments()).toBe(4);
    expect(await Event.countDocuments()).toBe(2);
    expect(await Comment.countDocuments()).toBe(3);
    expect(await Rating.countDocuments()).toBe(3);
    const realEvent = await Event.findById(fixture.realEventId);
    expect(realEvent?.users).toHaveLength(2);
    expect(realEvent?.comments).toHaveLength(2);
    expect(realEvent?.ratings).toHaveLength(2);
  });

  it("warns and stays dry-run when --apply and --dry-run are combined", async () => {
    await buildFixture();
    const out = captureStdout();
    const err = captureStderr();
    let result: PurgeFakeResult;
    try {
      result = await purgeFakeData({ apply: true, dryRun: true });
    } finally {
      out.restore();
      err.restore();
    }

    expect(result.dryRun).toBe(true);
    expect(result.users).toBe(2);
    expect(result.remaining).toBeUndefined();
    expect(err.text()).toContain("--dry-run overrides --apply");
    expect(out.text()).toContain("purge dryRun=true");
    expect(await User.countDocuments()).toBe(4);
    expect(await Event.countDocuments()).toBe(2);
  });

  it("applies the purge, preserves real data and is idempotent", async () => {
    const fixture = await buildFixture();
    const captured = captureStdout();
    let applied: PurgeFakeResult;
    try {
      applied = await purgeFakeData({ apply: true });
    } finally {
      captured.restore();
    }

    expect(applied).toEqual({
      dryRun: false,
      users: 2,
      events: 1,
      comments: 2,
      ratings: 2,
      attendanceLinks: 1,
      remaining: { users: 2, events: 1, comments: 1, ratings: 1 },
    });
    const output = captured.text();
    expect(output).toContain(
      "seed user username=johndoe email=johndoe@example.com",
    );
    expect(output).toContain(
      "purge dryRun=false users=2 events=1 comments=2 ratings=2 attendanceLinks=1",
    );
    expect(output).toContain("remaining users=2 events=1 comments=1 ratings=1");

    expect(await User.findById(fixture.seedUserId)).toBeNull();
    expect(await User.findById(fixture.exampleDisabledId)).toBeNull();
    expect(await User.findById(fixture.exampleActiveId)).not.toBeNull();
    expect(await User.findById(fixture.realUserId)).not.toBeNull();

    expect(await Event.findById(fixture.seedEventId)).toBeNull();
    expect(await Event.findById(fixture.realEventId)).not.toBeNull();
    expect(await Comment.findById(fixture.seedCommentId)).toBeNull();
    expect(await Comment.findById(fixture.commentOnSeedEventId)).toBeNull();
    expect(await Comment.findById(fixture.realCommentId)).not.toBeNull();
    expect(await Rating.findById(fixture.seedRatingId)).toBeNull();
    expect(await Rating.findById(fixture.ratingOnSeedEventId)).toBeNull();
    expect(await Rating.findById(fixture.realRatingId)).not.toBeNull();

    const realUser = await User.findById(fixture.realUserId);
    expect(realUser?.friends).toEqual([]);
    expect(realUser?.events.map(String)).toEqual([String(fixture.realEventId)]);
    expect(realUser?.createdEvents.map(String)).toEqual([
      String(fixture.realEventId),
    ]);

    const realEvent = await Event.findById(fixture.realEventId);
    expect(realEvent?.users.map(String)).toEqual([String(fixture.realUserId)]);
    expect(realEvent?.comments.map(String)).toEqual([
      String(fixture.realCommentId),
    ]);
    expect(realEvent?.ratings.map(String)).toEqual([
      String(fixture.realRatingId),
    ]);

    expect(await Category.countDocuments()).toBe(2);
    expect(await Category.findById(fixture.customCategoryId)).not.toBeNull();

    const second = await purgeFakeData({ apply: true });
    expect(second).toEqual({
      dryRun: false,
      users: 0,
      events: 0,
      comments: 0,
      ratings: 0,
      attendanceLinks: 0,
      remaining: { users: 2, events: 1, comments: 1, ratings: 1 },
    });
    expect(await User.countDocuments()).toBe(2);
    expect(await Event.countDocuments()).toBe(1);
    expect(await Comment.countDocuments()).toBe(1);
    expect(await Rating.countDocuments()).toBe(1);
  });

  it("refuses apply in production without ALLOW_PURGE_FAKE=1 before connecting", async () => {
    const previousEnv = process.env.NODE_ENV;
    const previousAllow = process.env.ALLOW_PURGE_FAKE;
    process.env.NODE_ENV = "production";
    delete process.env.ALLOW_PURGE_FAKE;
    try {
      await expect(
        purgeFakeData({
          apply: true,
          uri: "mongodb://127.0.0.1:1/eventnetwork",
        }),
      ).rejects.toThrow("ALLOW_PURGE_FAKE=1");
    } finally {
      process.env.NODE_ENV = previousEnv;
      if (previousAllow !== undefined) {
        process.env.ALLOW_PURGE_FAKE = previousAllow;
      }
    }
  });
});
