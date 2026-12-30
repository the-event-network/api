import { Types } from "mongoose";
import { IUser } from "../interfaces/entities";
import { EventOptions, UserOptions } from "../interfaces/options";
import Paginated from "../interfaces/Paginated";
import { User } from "../models";
import { PUBLIC_USER_SELECT } from "../mappers/user.mapper";

type WhereClause = {
  username?: string | { $in: string[] };
  email?: string | { $in: string[] };
  phone?: { $in: string[] };
  $or?: Array<{ email?: { $in: string[] } } | { phone?: { $in: string[] } }>;
};

export async function createOne(userData: Partial<IUser>): Promise<IUser> {
  const user = new User(userData);
  await user.validate();
  await user.save();
  return user as unknown as IUser;
}

export async function removeEvent(
  userId: string,
  eventId: string,
): Promise<IUser | null> {
  const user = await User.findOneAndUpdate(
    { _id: new Types.ObjectId(userId) },
    { $pull: { events: new Types.ObjectId(eventId) } },
    { returnDocument: "after" },
  );
  return user as unknown as IUser | null;
}

export async function removeCreatedEvent(
  userId: string,
  eventId: string,
): Promise<IUser | null> {
  const user = await User.findOneAndUpdate(
    { _id: new Types.ObjectId(userId) },
    { $pull: { createdEvents: new Types.ObjectId(eventId) } },
    { returnDocument: "after" },
  );
  return user as unknown as IUser | null;
}

export async function addEvent(
  userId: string,
  eventId: string,
): Promise<IUser | null> {
  const user = await User.findOneAndUpdate(
    { _id: new Types.ObjectId(userId) },
    { $addToSet: { events: new Types.ObjectId(eventId) } },
    { returnDocument: "after" },
  );
  return user as unknown as IUser | null;
}

export async function addCreatedEvent(
  userId: string,
  eventId: string,
): Promise<IUser | null> {
  const user = await User.findOneAndUpdate(
    { _id: new Types.ObjectId(userId) },
    { $addToSet: { createdEvents: new Types.ObjectId(eventId) } },
    { returnDocument: "after" },
  );
  return user as unknown as IUser | null;
}

export async function addPreferences(userId: string, categoryIds: string[]) {
  await User.updateOne(
    { _id: new Types.ObjectId(userId) },
    { $set: { preferences: categoryIds } },
  );
}

export async function updateOneById(
  userId: string,
  userData: Partial<IUser>,
): Promise<IUser | null> {
  const user = await User.findByIdAndUpdate(userId, userData, {
    returnDocument: "after",
    runValidators: true,
    select: "-password -salt -__v",
  });
  return user as unknown as IUser | null;
}

export async function unsetUserFields(
  userId: string,
  fields: string[],
): Promise<IUser | null> {
  const unset: Record<string, ""> = {};
  fields.forEach((field) => {
    unset[field] = "";
  });
  const user = await User.findByIdAndUpdate(
    userId,
    { $unset: unset },
    { returnDocument: "after", select: "-password -salt -__v" },
  );
  return user as unknown as IUser | null;
}

export async function getPayload(
  query: UserOptions = {},
): Promise<IUser | null> {
  const user = await User.findOne(query)
    .select("+password +salt")
    .populate({ path: "preferences", model: "Category" });
  return user as unknown as IUser | null;
}

export async function findEvents(
  userId: string,
  options: EventOptions,
  pagination = { skip: 0, limit: 20 },
): Promise<Paginated<IUser>> {
  const { maxDate } = options;
  const { skip, limit } = pagination;

  const result = await User.aggregate([
    { $match: { _id: new Types.ObjectId(userId) } },
    {
      $lookup: {
        from: "events",
        localField: "_id",
        foreignField: "users",
        as: "events",
      },
    },
    { $unwind: "$events" },
    { $match: { "events.end_date": { $lt: maxDate } } },
    { $project: { _id: 0, events: 1 } },
    {
      $facet: {
        paginatedResults: [{ $skip: skip }, { $limit: limit }],
        totalCount: [{ $count: "totalCount" }],
      },
    },
  ]);
  const data = result[0]?.paginatedResults ?? [];
  const total = result[0]?.totalCount[0]?.totalCount ?? 0;
  return { data, total };
}

export async function findAll(
  query: UserOptions = {},
): Promise<Paginated<IUser>> {
  const { username, email, usernames } = query;

  const where: WhereClause = {};

  if (username) where.username = username;
  if (email) where.email = email;
  if (usernames) where.username = { $in: usernames };

  const [data, total] = await Promise.all([
    User.find(where, "-password -salt -__v").populate({
      path: "preferences",
      model: "Category",
    }),
    User.countDocuments(where),
  ]);
  return { data: data as unknown as IUser[], total };
}

export async function matchContacts(
  userId: string,
  emails: string[],
  phones: string[],
): Promise<IUser[]> {
  if (emails.length === 0 && phones.length === 0) return [];

  const phoneSuffixes = Array.from(
    new Set(
      phones.map((phone) => (phone.length >= 10 ? phone.slice(-10) : phone)),
    ),
  );
  const conditions: Array<Record<string, unknown>> = [];
  if (emails.length > 0) {
    conditions.push({ normalizedEmail: { $in: emails } });
  }
  if (phones.length > 0) {
    conditions.push({ normalizedPhone: { $in: phones } });
    conditions.push({ normalizedPhoneSuffix: { $in: phoneSuffixes } });
  }

  const users = await User.aggregate([
    { $match: { _id: { $ne: new Types.ObjectId(userId) } } },
    {
      $addFields: {
        normalizedEmail: { $toLower: { $ifNull: ["$email", ""] } },
        normalizedPhone: {
          $reduce: {
            input: {
              $regexFindAll: {
                input: { $ifNull: ["$phone", ""] },
                regex: "[0-9]",
              },
            },
            initialValue: "",
            in: { $concat: ["$$value", "$$this.match"] },
          },
        },
      },
    },
    {
      $addFields: {
        normalizedPhoneSuffix: {
          $cond: [
            { $gte: [{ $strLenCP: "$normalizedPhone" }, 10] },
            {
              $substrCP: [
                "$normalizedPhone",
                { $subtract: [{ $strLenCP: "$normalizedPhone" }, 10] },
                10,
              ],
            },
            "$normalizedPhone",
          ],
        },
      },
    },
    { $match: { $or: conditions } },
    {
      $project: {
        _id: 1,
        username: 1,
        first_name: 1,
        last_name: 1,
        profile_img: 1,
        rating: 1,
        country: 1,
      },
    },
  ]);
  return users as unknown as IUser[];
}

export async function findAllFriends(
  userId: string,
  pagination = { skip: 0, limit: 20 },
): Promise<Paginated<IUser>> {
  const { skip, limit } = pagination;

  const result = await User.aggregate([
    { $match: { _id: new Types.ObjectId(userId) } },
    {
      $lookup: {
        from: "users",
        localField: "friends",
        foreignField: "_id",
        as: "friends",
        pipeline: [
          {
            $project: {
              _id: 1,
              username: 1,
              first_name: 1,
              last_name: 1,
              profile_img: 1,
              rating: 1,
              country: 1,
            },
          },
        ],
      },
    },
    { $unwind: "$friends" },
    { $project: { _id: 0, friends: 1 } },
    {
      $facet: {
        paginatedResults: [{ $skip: skip }, { $limit: limit }],
        totalCount: [{ $count: "totalCount" }],
      },
    },
  ]);

  const data = result[0]?.paginatedResults ?? [];
  const total = result[0]?.totalCount[0]?.totalCount ?? 0;

  return { data, total };
}

export async function findOne(query: UserOptions): Promise<IUser | null> {
  const user = await User.findOne(query, "-password -salt -__v").populate([
    { path: "preferences", model: "Category" },
    {
      path: "friends",
      model: "User",
      select: PUBLIC_USER_SELECT,
    },
    { path: "events", model: "Event" },
    { path: "createdEvents", model: "Event" },
  ]);
  return user as unknown as IUser | null;
}

export async function findOneById(userId: string): Promise<IUser | null> {
  const user = await User.findById(userId, "-password -salt -__v").populate([
    { path: "preferences", model: "Category" },
    {
      path: "friends",
      model: "User",
      select: PUBLIC_USER_SELECT,
    },
    { path: "events", model: "Event" },
    { path: "createdEvents", model: "Event" },
  ]);
  return user as unknown as IUser | null;
}

export async function findPublicById(userId: string): Promise<IUser | null> {
  const user = await User.findById(userId).select(PUBLIC_USER_SELECT);
  return user as unknown as IUser | null;
}

export async function addFriendRefs(
  userId: string,
  friendId: string,
): Promise<void> {
  const userObjectId = new Types.ObjectId(userId);
  const friendObjectId = new Types.ObjectId(friendId);
  await Promise.all([
    User.updateOne(
      { _id: userObjectId },
      { $addToSet: { friends: friendObjectId } },
    ),
    User.updateOne(
      { _id: friendObjectId },
      { $addToSet: { friends: userObjectId } },
    ),
  ]);
}

export async function removeFriendRefs(
  userId: string,
  friendId: string,
): Promise<void> {
  const userObjectId = new Types.ObjectId(userId);
  const friendObjectId = new Types.ObjectId(friendId);
  await Promise.all([
    User.updateOne(
      { _id: userObjectId },
      { $pull: { friends: friendObjectId } },
    ),
    User.updateOne(
      { _id: friendObjectId },
      { $pull: { friends: userObjectId } },
    ),
  ]);
}
