import { Types } from "mongoose";
import { IEvent } from "../interfaces/entities";
import { EventOptions } from "../interfaces/options";
import Paginated from "../interfaces/Paginated";
import { Event } from "../models";
import { PUBLIC_USER_SELECT } from "../mappers/user.mapper";
import { sortEventsByDistance, Coordinates } from "../utils/geo";

type Search = { $regex: string; $options: string };

type WhereClause = {
  private: boolean;
  start_date?: { $gte?: Date; $lte?: Date };
  category?: { $in: string[] } | string;
  createdBy?: string;
  country?: string;
  users?: { $in: Types.ObjectId[] };
  $or?: Array<{ title: Search } | { description: Search }>;
};

type Pagination = { skip: number; limit: number };

function resolveOrigin(query: EventOptions): Coordinates | null {
  if (
    typeof query.latitude === "number" &&
    typeof query.longitude === "number"
  ) {
    return { latitude: query.latitude, longitude: query.longitude };
  }
  return null;
}

function paginate<
  T extends {
    start_date: Date | string;
    latitude?: number;
    longitude?: number;
  },
>(
  events: T[],
  origin: Coordinates | null,
  pagination: Pagination,
): Paginated<T & { distanceKm?: number }> {
  const sorted = sortEventsByDistance(events, origin) as Array<
    T & { distanceKm?: number }
  >;
  const { skip, limit } = pagination;
  return { data: sorted.slice(skip, skip + limit), total: sorted.length };
}

export async function findOne(query: EventOptions = {}) {
  const event = await Event.findOne({
    private: false,
    ...query,
  }).populate({
    path: "category",
    model: "Category",
  });
  return event as unknown as IEvent | null;
}

export async function findRawById(id: string): Promise<IEvent | null> {
  const event = await Event.findById(id);
  return event as unknown as IEvent | null;
}

export async function removeUser(
  eventId: string,
  userId: string,
): Promise<IEvent | null> {
  const event = await Event.findOneAndUpdate(
    { _id: new Types.ObjectId(eventId) },
    { $pull: { users: new Types.ObjectId(userId) } },
    { returnDocument: "after" },
  );
  return event as unknown as IEvent | null;
}

export async function addUser(
  eventId: string,
  userId: string,
): Promise<IEvent | null> {
  const event = await Event.findOneAndUpdate(
    { _id: new Types.ObjectId(eventId) },
    { $addToSet: { users: new Types.ObjectId(userId) } },
    { returnDocument: "after" },
  );
  return event as unknown as IEvent | null;
}

async function findByUsername(
  searchTerm: string,
  query: EventOptions,
  pagination: Pagination,
): Promise<Paginated<IEvent>> {
  const match: Record<string, unknown> = {
    private: false,
    "createdByUser.username": { $regex: searchTerm, $options: "i" },
  };
  if (query.country) match.country = query.country;

  const result = await Event.aggregate([
    {
      $lookup: {
        from: "users",
        localField: "createdBy",
        foreignField: "_id",
        as: "createdByUser",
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
    { $match: match },
  ]);
  return paginate(
    result as unknown as IEvent[],
    resolveOrigin(query),
    pagination,
  );
}

async function findByCategory(
  searchTerm: string,
  query: EventOptions,
  pagination: Pagination,
): Promise<Paginated<IEvent>> {
  const match: Record<string, unknown> = {
    private: false,
    "categoryDetails.name": { $regex: searchTerm, $options: "i" },
  };
  if (query.country) match.country = query.country;

  const result = await Event.aggregate([
    {
      $lookup: {
        from: "categories",
        localField: "category",
        foreignField: "_id",
        as: "categoryDetails",
      },
    },
    { $match: match },
  ]);
  return paginate(
    result as unknown as IEvent[],
    resolveOrigin(query),
    pagination,
  );
}

export async function findAll(
  query: EventOptions = {},
  pagination: Pagination = { skip: 0, limit: 20 },
): Promise<Paginated<IEvent>> {
  const {
    minDate,
    maxDate,
    preferences,
    categoryId,
    search,
    searchTerm = "",
    createdBy,
    country,
  } = query;

  if (search === "user") {
    return findByUsername(searchTerm, query, pagination);
  }
  if (search === "category") {
    return findByCategory(searchTerm, query, pagination);
  }

  const where: WhereClause = { private: false };

  if (minDate) where.start_date = { $gte: minDate };
  if (maxDate) where.start_date = { ...where.start_date, $lte: maxDate };
  if (preferences) where.category = { $in: preferences };
  if (categoryId) where.category = categoryId;
  if (createdBy) where.createdBy = createdBy;
  if (country) where.country = country;

  if (search === "text") {
    where.$or = [
      { title: { $regex: searchTerm, $options: "i" } },
      { description: { $regex: searchTerm, $options: "i" } },
    ];
  }

  const docs = await Event.find(where)
    .populate({ path: "category", model: "Category" })
    .lean();
  return paginate(
    docs as unknown as IEvent[],
    resolveOrigin(query),
    pagination,
  );
}

export async function findOneById(id: string): Promise<IEvent | null> {
  const event = await Event.findById(id).populate([
    { path: "createdBy", model: "User", select: PUBLIC_USER_SELECT },
    {
      path: "comments",
      model: "Comment",
      populate: { path: "user", model: "User", select: PUBLIC_USER_SELECT },
    },
    { path: "category", model: "Category" },
    { path: "ratings", model: "Rating" },
    { path: "users", model: "User", select: PUBLIC_USER_SELECT },
  ]);
  return event as unknown as IEvent | null;
}

export async function addRating(
  eventId: string,
  ratingId: string,
): Promise<void> {
  await Event.findByIdAndUpdate(eventId, {
    $addToSet: { ratings: new Types.ObjectId(ratingId) },
  });
}

export async function createOne(eventData: Partial<IEvent>): Promise<IEvent> {
  const event = new Event(eventData);
  await event.validate();
  const saved = await event.save();
  const populated = await Event.findById(saved._id).populate([
    { path: "category", model: "Category", select: "name" },
    { path: "createdBy", model: "User", select: PUBLIC_USER_SELECT },
  ]);
  return populated as unknown as IEvent;
}

export async function updateOneById(
  id: string,
  eventData: Partial<IEvent>,
): Promise<void> {
  await Event.findByIdAndUpdate(id, eventData);
}

export async function removeOneById(id: string): Promise<void> {
  await Event.findByIdAndDelete(id);
}
