import { Schema, model, Error, Types } from "mongoose";
import { isDate, isISO31661Alpha2, isURL } from "validator";
import { IEvent } from "../interfaces/entities";
import HttpError from "../interfaces/HttpError";

export type StoredEvent = Omit<
  IEvent,
  "_id" | "category" | "createdBy" | "comments" | "ratings" | "users"
> & {
  _id: Types.ObjectId;
  category: Types.ObjectId;
  createdBy: Types.ObjectId;
  comments: Types.ObjectId[];
  ratings: Types.ObjectId[];
  users: Types.ObjectId[];
};

const EventSchema = new Schema<StoredEvent>({
  title: { type: String, required: [true, "Title required"] },
  description: {
    type: String,
    required: [true, "Description required"],
  },
  img: { type: String, validate: isURL },
  start_date: {
    type: Date,
    validate: isDate,
    required: [true, "Start date required"],
  },
  end_date: {
    type: Date,
    validate: isDate,
    required: [true, "End date required"],
  },
  location: {
    type: String,
    required: [true, "Location required"],
  },
  country: {
    type: String,
    required: [true, "Country required"],
    uppercase: true,
    validate: {
      validator: (value: string) => isISO31661Alpha2(value),
      message: "Invalid country code",
    },
  },
  latitude: {
    type: Number,
    required: [true, "Latitude required"],
    min: [-90, "Invalid coordinates"],
    max: [90, "Invalid coordinates"],
  },
  longitude: {
    type: Number,
    required: [true, "Longitude required"],
    min: [-180, "Invalid coordinates"],
    max: [180, "Invalid coordinates"],
  },
  city: { type: String },
  created_at: {
    type: String,
    default: Date().substring(0, 15),
  },
  min_age: { type: Number, default: 0 },
  max_age: { type: Number, default: 99 },
  min_to_pay: { type: Number, default: 0 },
  total_to_pay: { type: Number, default: 0 },
  link_to_pay: { type: String, default: "" },
  deadline_to_pay: {
    type: Date,
    default: new Date(),
  },
  category: {
    type: Schema.Types.ObjectId,
    ref: "Category",
  },
  createdBy: {
    type: Schema.Types.ObjectId,
    ref: "User",
  },
  comments: [{ type: Schema.Types.ObjectId, ref: "Comment" }],
  ratings: [{ type: Schema.Types.ObjectId, ref: "Rating" }],
  private: { type: Boolean, default: false },
  users: [{ type: Schema.Types.ObjectId, ref: "User" }],
});

EventSchema.index({ title: 1, start_date: 1, location: 1 }, { unique: true });
EventSchema.index({ country: 1, start_date: 1 });

EventSchema.set("toJSON", { getters: true, virtuals: true });

EventSchema.virtual("ended").get(function () {
  return this.start_date < new Date();
});

EventSchema.post(
  "save",
  function (error: Error, _doc: StoredEvent, next: (err?: Error) => void) {
    if (error.name !== "MongoServerError") return next(error);
    return next(new HttpError(400, "Event already exists") as unknown as Error);
  },
);

export default model<StoredEvent>("Event", EventSchema);
