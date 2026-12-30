import { Schema, model, Types } from "mongoose";
import IRating from "../interfaces/entities/Rating";

export type StoredRating = Omit<
  IRating,
  "_id" | "ratedBy" | "event" | "ratedUser"
> & {
  _id: Types.ObjectId;
  ratedBy: Types.ObjectId;
  event: Types.ObjectId;
  ratedUser: Types.ObjectId;
};

const RatingSchema = new Schema<StoredRating>({
  ratedBy: { type: Schema.Types.ObjectId, ref: "User" },
  event: { type: Schema.Types.ObjectId, ref: "Event" },
  ratedUser: { type: Schema.Types.ObjectId, ref: "User" },
  rating: { type: Number },
});

export default model<StoredRating>("Rating", RatingSchema);
