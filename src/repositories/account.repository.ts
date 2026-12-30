import mongoose, { ClientSession, Types } from "mongoose";
import { Comment, Event, Rating, User } from "../models";

export interface AccountCleanupResult {
  eventIds: string[];
}

function sessionOptions(session: ClientSession | undefined): {
  session?: ClientSession;
} {
  return session ? { session } : {};
}

export async function isTransactionSupported(): Promise<boolean> {
  const db = mongoose.connection.db;
  if (!db) return false;
  try {
    const hello: Record<string, unknown> = await db.admin().command({
      hello: 1,
    });
    return typeof hello.setName === "string" || hello.msg === "isdbgrid";
  } catch (err) {
    return false;
  }
}

export async function deleteAccountData(
  userId: string,
  session?: ClientSession,
): Promise<AccountCleanupResult> {
  const targetId = new Types.ObjectId(userId);
  const options = sessionOptions(session);

  const createdEvents = await Event.find({ createdBy: targetId })
    .select("_id")
    .session(session ?? null);
  const attendedEvents = await Event.find({ users: targetId })
    .select("_id")
    .session(session ?? null);
  const createdEventIds = createdEvents.map((event) => event._id);

  const userComments = await Comment.find({ user: targetId })
    .select("_id event")
    .session(session ?? null);
  const createdEventComments =
    createdEventIds.length > 0
      ? await Comment.find({ event: { $in: createdEventIds } })
          .select("_id event")
          .session(session ?? null)
      : [];

  const ratingConditions: Array<Record<string, unknown>> = [
    { ratedBy: targetId },
    { ratedUser: targetId },
  ];
  if (createdEventIds.length > 0) {
    ratingConditions.push({ event: { $in: createdEventIds } });
  }
  const ratings = await Rating.find({ $or: ratingConditions })
    .select("_id event")
    .session(session ?? null);

  const commentIds = [...userComments, ...createdEventComments].map(
    (comment) => comment._id,
  );
  const ratingIds = ratings.map((rating) => rating._id);
  const affectedEventIds = new Set<string>();
  [
    ...createdEventIds,
    ...attendedEvents.map((event) => event._id),
    ...ratings.map((rating) => rating.event),
    ...userComments.map((comment) => comment.event),
    ...createdEventComments.map((comment) => comment.event),
  ].forEach((eventId) => {
    if (eventId) affectedEventIds.add(String(eventId));
  });

  await Comment.deleteMany({ _id: { $in: commentIds } }, options);
  await Event.updateMany(
    {},
    { $pull: { comments: { $in: commentIds } } },
    options,
  );
  await Rating.deleteMany({ _id: { $in: ratingIds } }, options);
  await Event.updateMany(
    {},
    { $pull: { ratings: { $in: ratingIds } } },
    options,
  );
  await Event.deleteMany({ _id: { $in: createdEventIds } }, options);
  await Event.updateMany(
    { users: targetId },
    { $pull: { users: targetId } },
    options,
  );
  await User.updateMany(
    { friends: targetId },
    { $pull: { friends: targetId } },
    options,
  );
  await User.updateMany(
    {},
    {
      $pull: {
        events: { $in: createdEventIds },
        createdEvents: { $in: createdEventIds },
      },
    },
    options,
  );
  await User.deleteOne({ _id: targetId }, options);

  return { eventIds: Array.from(affectedEventIds) };
}
