import { Types } from "mongoose";
import { generateToken } from "../config/tokens";
import UserDto from "../interfaces/dto/user.dto";
import { IUser } from "../interfaces/entities";
import { Language } from "../interfaces/entities/User";
import HttpError from "../interfaces/HttpError";
import { InvitationOptions, UserOptions } from "../interfaces/options";
import * as userMapper from "../mappers/user.mapper";
import * as userRepository from "../repositories/user.repository";
import * as emailRepository from "../repositories/email.repository";
import * as whatsappRepository from "../repositories/whatsapp.repository";
import { normalizeCountry } from "../utils/geo";

const MAX_CONTACTS = 500;

export async function inviteUsers(data: InvitationOptions, userId: string) {
  const usernames = data.users;
  const eventTitle = data.plan.title;
  const user = await userRepository.findOneById(userId);
  if (!user) return;

  const { data: invitedUsers } = await userRepository.findAll({ usernames });
  invitedUsers.forEach(async (invitedUser) => {
    switch (data.method) {
      case "email":
        await emailRepository.send({
          email: invitedUser.email,
          username: user.username,
          eventId: data.plan._id,
          eventTitle,
        });
        break;
      case "phone":
        if (!invitedUser.phone) return;
        await whatsappRepository.send({
          username: invitedUser.username,
          eventTitle,
          eventId: data.plan._id,
          to: invitedUser.phone,
        });
        break;
    }
  });
}

function parseCountryInput(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new HttpError(400, "Invalid country code");
  }
  if (value.trim() === "") return undefined;
  const country = normalizeCountry(value);
  if (!country) throw new HttpError(400, "Invalid country code");
  return country;
}

function parseLanguageInput(value: unknown): Language | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new HttpError(400, "Invalid language");
  }
  if (value.trim() === "") return undefined;
  if (value !== "en" && value !== "es") {
    throw new HttpError(400, "Invalid language");
  }
  return value;
}

export async function login(usernameInput: unknown, password: unknown) {
  const username =
    typeof usernameInput === "string" ? usernameInput.trim() : "";
  const passwordValue = typeof password === "string" ? password : "";
  if (!username || !passwordValue) {
    throw new HttpError(401, "Invalid username or password");
  }

  const user = await userRepository.getPayload({ username });
  if (!user || user.disabled) {
    throw new HttpError(401, "Invalid username or password");
  }

  const isValid = await user.validatePassword(passwordValue);
  if (!isValid) throw new HttpError(401, "Invalid username or password");

  const token = generateToken({
    _id: String(user._id),
    username: user.username,
    country: user.country,
  });
  return { token, user: userMapper.toOwnProfile(user) };
}

export async function addPreferences(userId: string, categoryIds: string[]) {
  const user = await userRepository.findOneById(userId);
  if (!user) throw new HttpError(404, "User not found");
  await userRepository.addPreferences(userId, categoryIds);
  await userRepository.updateOneById(user._id, { new_user: false });
}

export async function getUser(userQuery: UserOptions): Promise<IUser> {
  const user = await userRepository.findOne(userQuery);
  if (!user) throw new HttpError(404, "User not found");
  return user;
}

export async function addUser(userData: UserDto) {
  const country = parseCountryInput(userData.country);
  const language = parseLanguageInput(userData.language);
  const user = userMapper.fromDtoToEntity({
    ...userData,
    country,
    language,
  });
  await userRepository.createOne(user);
}

export async function getOwnProfile(userId: string) {
  const user = await userRepository.findOneById(userId);
  if (!user) throw new HttpError(404, "User not found");
  return userMapper.toOwnProfile(user);
}

export async function getPublicProfile(userId: string) {
  if (!Types.ObjectId.isValid(userId)) {
    throw new HttpError(404, "User not found");
  }
  const user = await userRepository.findPublicById(userId);
  if (!user) throw new HttpError(404, "User not found");
  return userMapper.toPublicProfile(user);
}

export async function updateUser(
  userId: string,
  body: Record<string, unknown>,
) {
  const update: Partial<IUser> = {};
  const unsetFields: string[] = [];
  const stringFields = [
    "first_name",
    "last_name",
    "email",
    "phone",
    "address",
    "profile_img",
  ] as const;

  for (const field of stringFields) {
    const value = body[field];
    if (typeof value !== "string") continue;
    if (field === "email") update[field] = value.trim().toLowerCase();
    else if (field === "phone") update[field] = value.replace(/\D/g, "");
    else update[field] = value;
  }

  if (body.birthdate !== undefined && body.birthdate !== null) {
    const birthdate = new Date(String(body.birthdate));
    if (Number.isNaN(birthdate.getTime())) {
      throw new HttpError(400, "Invalid birthdate");
    }
    update.birthdate = birthdate;
  }

  if ("country" in body) {
    const rawCountry = body.country;
    if (
      rawCountry === null ||
      (typeof rawCountry === "string" && rawCountry.trim() === "")
    ) {
      unsetFields.push("country");
    } else {
      const country = parseCountryInput(rawCountry);
      if (country) update.country = country;
    }
  }

  if ("language" in body) {
    const rawLanguage = body.language;
    if (
      rawLanguage === null ||
      (typeof rawLanguage === "string" && rawLanguage.trim() === "")
    ) {
      unsetFields.push("language");
    } else {
      const language = parseLanguageInput(rawLanguage);
      if (language) update.language = language;
    }
  }

  if (Object.keys(update).length > 0) {
    await userRepository.updateOneById(userId, update);
  }
  if (unsetFields.length > 0) {
    await userRepository.unsetUserFields(userId, unsetFields);
  }
  return await getOwnProfile(userId);
}

export async function matchContacts(
  userId: string,
  input: {
    emails?: unknown;
    phones?: unknown;
  },
) {
  if (input.emails !== undefined && !Array.isArray(input.emails)) {
    throw new HttpError(400, "Invalid contacts");
  }
  if (input.phones !== undefined && !Array.isArray(input.phones)) {
    throw new HttpError(400, "Invalid contacts");
  }
  const rawEmails: unknown[] = input.emails ?? [];
  const rawPhones: unknown[] = input.phones ?? [];
  if (rawEmails.length > MAX_CONTACTS || rawPhones.length > MAX_CONTACTS) {
    throw new HttpError(400, "Too many contacts (max 500 per list)");
  }

  const emails = Array.from(
    new Set(
      rawEmails
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.trim().toLowerCase())
        .filter((value) => value !== ""),
    ),
  );
  const phones = Array.from(
    new Set(
      rawPhones
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.replace(/\D/g, ""))
        .filter((value) => value !== ""),
    ),
  );

  const users = await userRepository.matchContacts(userId, emails, phones);
  const data = users.map((user) => userMapper.toPublicProfile(user));
  return { data, total: data.length };
}

function normalizedFriendId(userId: string, friendId: unknown): string {
  if (typeof friendId !== "string" || !Types.ObjectId.isValid(friendId)) {
    throw new HttpError(400, "Invalid friend id");
  }
  const userObjectId = new Types.ObjectId(userId);
  const friendObjectId = new Types.ObjectId(friendId);
  if (userObjectId.equals(friendObjectId)) {
    throw new HttpError(400, "Cannot use yourself as a friend");
  }
  return friendObjectId.toString();
}

export async function addFriend(userId: string, friendId: unknown) {
  const targetId = normalizedFriendId(userId, friendId);
  const friend = await userRepository.findPublicById(targetId);
  if (!friend) throw new HttpError(404, "User not found");
  await userRepository.addFriendRefs(userId, targetId);
}

export async function removeUserFriend(userId: string, friendId: string) {
  const targetId = normalizedFriendId(userId, friendId);
  const friend = await userRepository.findPublicById(targetId);
  if (!friend) throw new HttpError(404, "User not found");
  await userRepository.removeFriendRefs(userId, targetId);
}

export async function getUserFriends(userId: string) {
  const paginatedUsers = await userRepository.findAllFriends(userId);
  if (!paginatedUsers) throw new HttpError(404, "User not found");
  const rows = paginatedUsers.data as unknown as Array<{ friends: IUser }>;
  return {
    data: rows.map((row) => userMapper.toPublicProfile(row.friends)),
    total: paginatedUsers.total,
  };
}
