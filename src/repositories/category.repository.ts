import { ICategory } from "../interfaces/entities";
import Paginated from "../interfaces/Paginated";
import { Category } from "../models";

export async function findOne(name: string): Promise<ICategory | null> {
  const category = await Category.findOne({ name });
  return category as unknown as ICategory | null;
}

export async function findAll(
  query = {},
  pagination = { skip: 0, limit: 20 },
): Promise<Paginated<ICategory>> {
  const { skip, limit } = pagination;
  const [data, total] = await Promise.all([
    Category.find(query).skip(skip).limit(limit),
    Category.countDocuments(query),
  ]);
  return { data: data as unknown as ICategory[], total };
}

export async function createOne(
  category: Partial<ICategory>,
): Promise<ICategory> {
  const newCategory = new Category(category);
  await newCategory.save();
  return newCategory as unknown as ICategory;
}

export async function removeOneById(id: string): Promise<void> {
  await Category.findByIdAndDelete(id);
}
