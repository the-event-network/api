import { IRating } from "../interfaces/entities";
import { RatingOptions } from "../interfaces/options";
import Paginated from "../interfaces/Paginated";
import { Rating } from "../models";
import { Types } from "mongoose";

export async function findOne(query: RatingOptions): Promise<IRating | null> {
  const rating = await Rating.findOne(query);
  return rating as unknown as IRating | null;
}

export async function getAverageByOrganizer(
  organizerId: string,
): Promise<number | null> {
  const result: { avgRating: number }[] = await Rating.aggregate([
    {
      $lookup: {
        from: "events",
        localField: "event",
        foreignField: "_id",
        as: "eventDoc",
      },
    },
    { $unwind: "$eventDoc" },
    { $match: { "eventDoc.createdBy": new Types.ObjectId(organizerId) } },
    { $group: { _id: null, avgRating: { $avg: "$rating" } } },
  ]);
  return result[0]?.avgRating ?? null;
}

export async function findAll(
  query = {},
  pagination = { skip: 0, limit: 20 },
): Promise<Paginated<IRating>> {
  const { skip, limit } = pagination;
  const [data, total] = await Promise.all([
    Rating.find(query).skip(skip).limit(limit),
    Rating.countDocuments(query),
  ]);
  return { data: data as unknown as IRating[], total };
}

export async function createOne(category: Partial<IRating>): Promise<IRating> {
  const newRating = new Rating(category);
  await newRating.save();
  return newRating as unknown as IRating;
}

export async function upsertOne(
  query: RatingOptions,
  data: Partial<IRating>,
): Promise<IRating> {
  const { rating, ...onInsertFields } = data;
  const ratingResult = await Rating.findOneAndUpdate(
    query,
    { $set: { rating }, $setOnInsert: onInsertFields },
    { returnDocument: "after", upsert: true },
  );
  return ratingResult as unknown as IRating;
}

export async function removeOneById(id: string): Promise<void> {
  await Rating.findByIdAndDelete(id);
}
