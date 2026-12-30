import { Types } from "mongoose";
import { generateToken } from "../../src/config/tokens";
import { IEvent, IUser } from "../../src/interfaces/entities";
import { Category, Event, User } from "../../src/models";

let counter = 0;

export function uniqueSuffix(): string {
  counter += 1;
  return `${Date.now().toString(36)}${counter}`;
}

export interface CreateUserOptions {
  username?: string;
  email?: string;
  password?: string;
  country?: string;
  language?: "en" | "es";
  disabled?: boolean;
  first_name?: string;
  last_name?: string;
  phone?: string;
}

export interface TestUser {
  user: IUser;
  token: string;
  password: string;
}

export async function createUser(
  options: CreateUserOptions = {},
): Promise<TestUser> {
  const suffix = uniqueSuffix();
  const password = options.password ?? "Password1!";
  const created = await User.create({
    username: options.username ?? `user_${suffix}`,
    password,
    email: options.email ?? `user_${suffix}@test.com`,
    first_name: options.first_name,
    last_name: options.last_name,
    country: options.country,
    language: options.language,
    disabled: options.disabled ?? false,
    phone: options.phone,
  });
  const user = created as unknown as IUser;
  const token = generateToken({
    _id: String(user._id),
    username: user.username,
    country: user.country,
  });
  return { user, token, password };
}

export async function createCategory(name?: string) {
  return await Category.create({ name: name ?? `Category_${uniqueSuffix()}` });
}

export interface CreateEventOptions {
  title?: string;
  description?: string;
  location?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
  city?: string;
  start_date?: Date;
  end_date?: Date;
  createdBy: string;
  private?: boolean;
  users?: string[];
  category?: string;
}

export async function createTestEvent(
  options: CreateEventOptions,
): Promise<IEvent> {
  const suffix = uniqueSuffix();
  const start = options.start_date ?? new Date("2030-01-01T12:00:00.000Z");
  const end = options.end_date ?? new Date("2030-01-01T14:00:00.000Z");
  const event = await Event.create({
    title: options.title ?? `Event_${suffix}`,
    description: options.description ?? "Test event",
    location: options.location ?? "Test location",
    country: options.country ?? "MX",
    latitude: options.latitude ?? 19.0414,
    longitude: options.longitude ?? -98.2063,
    city: options.city ?? "Puebla",
    start_date: start,
    end_date: end,
    createdBy: new Types.ObjectId(options.createdBy),
    private: options.private ?? false,
    users: (options.users ?? []).map((id) => new Types.ObjectId(id)),
    category: options.category
      ? new Types.ObjectId(options.category)
      : undefined,
  });
  return event as unknown as IEvent;
}

export function bearer(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}
