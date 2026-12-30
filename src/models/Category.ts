import { Schema, model, Types } from "mongoose";
import { ICategory } from "../interfaces/entities";

export type StoredCategory = Omit<ICategory, "_id"> & { _id: Types.ObjectId };

const CategorySchema = new Schema<StoredCategory>({
  name: { type: String, required: true, unique: true },
});

export default model<StoredCategory>("Category", CategorySchema);
