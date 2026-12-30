import { Types, model, Schema } from "mongoose";
import { IComment } from "../interfaces/entities";

export type StoredComment = Omit<IComment, "_id" | "user" | "event"> & {
  _id: Types.ObjectId;
  user?: Types.ObjectId;
  event?: Types.ObjectId;
};

const CommentSchema = new Schema<StoredComment>({
  text: { type: String, required: true },
  user: { type: Schema.Types.ObjectId, ref: "User" },
  event: { type: Schema.Types.ObjectId, ref: "Event" },
});

export default model<StoredComment>("Comment", CommentSchema);
