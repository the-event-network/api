import UserDto from "../interfaces/dto/user.dto";
import { ICategory, IUser } from "../interfaces/entities";
import { Language } from "../interfaces/entities/User";

export interface PublicProfile {
  _id: string;
  username: string;
  first_name?: string;
  last_name?: string;
  profile_img?: string;
  rating?: number;
  country?: string;
}

export interface OwnProfile extends PublicProfile {
  email: string;
  phone?: string;
  birthdate?: Date;
  address?: string;
  language: Language;
  preferences: ICategory[];
  new_user: boolean;
}

export const PUBLIC_USER_SELECT =
  "_id username first_name last_name profile_img rating country";

type UserSource = Partial<IUser> & { _id: string | { toString(): string } };

export function toPublicProfile(user: UserSource): PublicProfile {
  const profile: PublicProfile = {
    _id: String(user._id),
    username: user.username ?? "",
  };
  if (user.first_name !== undefined) profile.first_name = user.first_name;
  if (user.last_name !== undefined) profile.last_name = user.last_name;
  if (user.profile_img !== undefined) profile.profile_img = user.profile_img;
  if (user.rating !== undefined) profile.rating = user.rating;
  if (user.country !== undefined) profile.country = user.country;
  return profile;
}

export function toOwnProfile(user: UserSource): OwnProfile {
  const profile: OwnProfile = {
    ...toPublicProfile(user),
    email: user.email ?? "",
    language: user.language === "es" ? "es" : "en",
    preferences: Array.isArray(user.preferences)
      ? user.preferences.map((category) => ({
          _id: String(category._id),
          name: category.name,
        }))
      : [],
    new_user: Boolean(user.new_user),
  };
  if (user.phone !== undefined) profile.phone = user.phone;
  if (user.birthdate !== undefined) profile.birthdate = user.birthdate;
  if (user.address !== undefined) profile.address = user.address;
  return profile;
}

export function fromDtoToEntity(userDto: UserDto): Partial<IUser> {
  const {
    username,
    password,
    first_name,
    last_name,
    email,
    birthdate,
    phone,
    profile_img,
    address,
    country,
    language,
    new_user,
  } = userDto;

  const normalizedEmail =
    typeof email === "string" ? email.trim().toLowerCase() : "";
  const userEntity: Partial<IUser> = {
    username,
    password,
    email: normalizedEmail,
    first_name,
    last_name,
  };

  if (birthdate) userEntity.birthdate = new Date(birthdate);
  if (typeof phone === "string" && phone) {
    userEntity.phone = phone.replace(/\D/g, "");
  }
  if (profile_img) userEntity.profile_img = profile_img;
  if (address) userEntity.address = address;
  if (country) userEntity.country = country;
  if (language === "en" || language === "es") userEntity.language = language;
  if (new_user) userEntity.new_user = new_user;

  return userEntity;
}

export function addUser(users: IUser[], user: IUser): IUser[] {
  return [...users, user];
}

export function removeUser(users: IUser[], user: IUser): IUser[] {
  return users.filter((_user: IUser) => String(_user._id) !== String(user._id));
}
