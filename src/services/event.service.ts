import { Types } from "mongoose";
import { EventOptions, CategoryOptions } from "../interfaces/options";
import HttpError from "../interfaces/HttpError";
import { IUser } from "../interfaces/entities";
import { EventDto } from "../interfaces/dto";
import AuthUser from "../interfaces/AuthUser";
import * as eventMapper from "../mappers/event.mapper";
import { ResolvedEventCoordinates } from "../mappers/event.mapper";
import * as categoryMapper from "../mappers/category.mapper";
import * as categoryRepository from "../repositories/category.repository";
import * as eventRepository from "../repositories/event.repository";
import * as ratingRepository from "../repositories/rating.repository";
import * as userRepository from "../repositories/user.repository";
import * as geocoder from "./geocoder.service";
import { getOrSet, del, delPattern } from "../cache";
import { eventDetailKey, eventListKey } from "../cache/keys";
import {
  hasExplicitCoordinateInput,
  normalizeCountry,
  parseExplicitCoordinates,
  roundCoordinate,
} from "../utils/geo";
import { GeoContext, geoCacheKey, geoMeta } from "./geo.service";

const EVENT_DETAIL_TTL = 300;
const EVENT_LIST_TTL = 120;

const EMPTY_GEO: GeoContext = {
  country: null,
  city: null,
  latitude: null,
  longitude: null,
  source: "none",
};

function ensureEventId(eventId: string): string {
  if (!Types.ObjectId.isValid(eventId)) {
    throw new HttpError(400, "Invalid identifier");
  }
  return eventId;
}

function parseDateOption(value: unknown): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new HttpError(400, "Invalid date");
    }
    return value;
  }
  if (typeof value === "string") {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new HttpError(400, "Invalid date");
    }
    return parsed;
  }
  throw new HttpError(400, "Invalid date");
}

function normalizeDateOptions(options: EventOptions): EventOptions {
  const normalized: EventOptions = { ...options };
  if ("minDate" in options) {
    const minDate = parseDateOption(options.minDate);
    if (minDate) normalized.minDate = minDate;
    else delete normalized.minDate;
  }
  if ("maxDate" in options) {
    const maxDate = parseDateOption(options.maxDate);
    if (maxDate) normalized.maxDate = maxDate;
    else delete normalized.maxDate;
  }
  return normalized;
}

function resolveCountry(value: unknown): string {
  const country = normalizeCountry(value);
  if (!country) throw new HttpError(400, "Invalid country code");
  return country;
}

interface CoordinateInput {
  location?: unknown;
  country: string;
  latitude?: unknown;
  longitude?: unknown;
  city?: unknown;
}

async function resolveCoordinates(
  input: CoordinateInput,
): Promise<ResolvedEventCoordinates> {
  if (hasExplicitCoordinateInput(input.latitude, input.longitude)) {
    const coordinates = parseExplicitCoordinates(
      input.latitude,
      input.longitude,
    );
    if (!coordinates) throw new HttpError(400, "Invalid coordinates");
    const result: ResolvedEventCoordinates = { ...coordinates };
    if (typeof input.city === "string" && input.city.trim() !== "") {
      result.city = input.city.trim();
    }
    return result;
  }

  const location = typeof input.location === "string" ? input.location : "";
  const geocoded = await geocoder.geocodeLocation(location, input.country);
  const result: ResolvedEventCoordinates = {
    latitude: geocoded.latitude,
    longitude: geocoded.longitude,
  };
  if (typeof input.city === "string" && input.city.trim() !== "") {
    result.city = input.city.trim();
  } else if (geocoded.city) {
    result.city = geocoded.city;
  }
  return result;
}

function queryWithGeo(options: EventOptions, geo: GeoContext): EventOptions {
  return {
    ...options,
    country: geo.country ?? undefined,
    latitude: geo.latitude ?? undefined,
    longitude: geo.longitude ?? undefined,
  };
}

function cacheGeoKey(geo: GeoContext) {
  const key = geoCacheKey(geo);
  return {
    country: key.country,
    latitude: key.latitude,
    longitude: key.longitude,
  };
}

function geoCacheDescriptor(geo: GeoContext): string {
  const key = cacheGeoKey(geo);
  const lat = key.latitude === null ? "" : roundCoordinate(key.latitude);
  const lng = key.longitude === null ? "" : roundCoordinate(key.longitude);
  return `${key.country ?? ""}:${lat}:${lng}`;
}

export async function enroll(eventId: string, userId: string) {
  ensureEventId(eventId);
  const event = await eventRepository.addUser(eventId, userId);
  if (!event) throw new HttpError(404, "Event not found");

  const user = await userRepository.addEvent(userId, eventId);
  if (!user) throw new HttpError(404, "User not found");

  await del(eventDetailKey(eventId));
  return event;
}

export async function rateEvent(
  ratedBy: AuthUser,
  eventId: string,
  rating: number,
) {
  const event = await eventRepository.findOneById(eventId);
  if (!event) throw new HttpError(404, "Event not found");

  const savedRating = await ratingRepository.upsertOne(
    { ratedBy: ratedBy._id, event: eventId },
    { rating, ratedUser: event.createdBy, event },
  );
  if (savedRating._id)
    await eventRepository.addRating(eventId, savedRating._id);

  await del(eventDetailKey(eventId));
}

export async function getUserRatingForEvent(userId: string, eventId: string) {
  const rating = await ratingRepository.findOne({
    ratedBy: userId,
    event: eventId,
  });
  return rating?.rating ?? null;
}

export async function stopParticipating(user: AuthUser, eventId: string) {
  ensureEventId(eventId);
  const event = await eventRepository.findOneById(eventId);
  if (!event) throw new HttpError(404, "Event not found");

  await eventRepository.removeUser(eventId, user._id);
  await userRepository.removeEvent(user._id, eventId);
  await del(eventDetailKey(eventId));
}

export async function createNewEvent(eventData: EventDto, user: AuthUser) {
  const fullUser = await userRepository.findOneById(user._id);
  if (!fullUser) throw new HttpError(401, "Unauthorized");

  const category = await categoryRepository.findOne(eventData.category);
  if (!category) throw new HttpError(404, "Category not found");

  const country = resolveCountry(eventData.country);
  const coordinates = await resolveCoordinates({
    location: eventData.location,
    country,
    latitude: eventData.latitude,
    longitude: eventData.longitude,
    city: eventData.city,
  });

  const event = eventMapper.fromDtoToEntity(
    { ...eventData, country },
    coordinates,
  );
  event.category = category;
  event.createdBy = String(fullUser._id) as unknown as IUser;
  const newEvent = await eventRepository.createOne(event);
  await userRepository.addCreatedEvent(fullUser._id, newEvent._id);
  await delPattern("events:list:*");
  return newEvent;
}

export async function findEventById(eventId: string) {
  return getOrSet(eventDetailKey(eventId), EVENT_DETAIL_TTL, () =>
    eventRepository.findOneById(eventId),
  );
}

export async function getEvents(
  options: EventOptions,
  geo: GeoContext = EMPTY_GEO,
) {
  const normalizedOptions = normalizeDateOptions(options);
  const query = queryWithGeo(normalizedOptions, geo);
  const descriptor = {
    kind: "feed",
    options: { ...normalizedOptions, geo: geoCacheDescriptor(geo) },
  };
  const result = await getOrSet(eventListKey(descriptor), EVENT_LIST_TTL, () =>
    eventRepository.findAll(query),
  );
  return { ...result, meta: geoMeta(geo) };
}

export async function getEventsByUserPreferences(
  userId: string,
  geo: GeoContext = EMPTY_GEO,
) {
  const user = await userRepository.findOneById(userId);
  if (!user) throw new HttpError(404, "User not found");

  const preferences = categoryMapper.fromEntitiesToArray(user.preferences);
  const query: EventOptions = {
    preferences,
    country: geo.country ?? undefined,
    latitude: geo.latitude ?? undefined,
    longitude: geo.longitude ?? undefined,
  };
  const descriptor = {
    kind: "recommended",
    userId,
    preferences,
    geo: geoCacheDescriptor(geo),
  };
  const result = await getOrSet(eventListKey(descriptor), EVENT_LIST_TTL, () =>
    eventRepository.findAll(query),
  );
  return { ...result, meta: geoMeta(geo) };
}

export async function getEventsByCategory(query: CategoryOptions) {
  if (!query.name) throw new HttpError(400, "No category name specified");

  const category = await categoryRepository.findOne(query.name);
  if (!category) throw new HttpError(404, "Event not found");

  return getOrSet(
    eventListKey({ kind: "category", categoryId: category._id }),
    EVENT_LIST_TTL,
    () => eventRepository.findAll({ categoryId: category._id }),
  );
}

export async function getEventsByUser(user: IUser) {
  return user.events;
}

export async function getEventsByQuery(
  query: EventOptions,
  geo: GeoContext = EMPTY_GEO,
) {
  const normalizedQuery = normalizeDateOptions(query);
  const resolvedQuery = queryWithGeo(normalizedQuery, geo);
  const descriptor = {
    kind: "search",
    options: { ...normalizedQuery, geo: geoCacheDescriptor(geo) },
  };
  const result = await getOrSet(eventListKey(descriptor), EVENT_LIST_TTL, () =>
    eventRepository.findAll(resolvedQuery),
  );
  return { ...result, meta: geoMeta(geo) };
}

export async function getUserEvents(userId: string) {
  const paginatedUsers = await userRepository.findEvents(userId, {
    maxDate: new Date(),
  });
  return {
    data: paginatedUsers.data.map(({ events }: IUser) => events),
    total: paginatedUsers.total,
  };
}

export async function getCreatedEvents(userId: string) {
  return getOrSet(
    eventListKey({ kind: "created", createdBy: userId }),
    EVENT_LIST_TTL,
    () => eventRepository.findAll({ createdBy: userId }),
  );
}

export async function removeEvent(eventId: string, user: AuthUser) {
  const event = await eventRepository.findRawById(eventId);
  if (!event) throw new HttpError(404, "Event not found");

  await eventRepository.removeOneById(eventId);
  await userRepository.removeEvent(user._id, eventId);
  await userRepository.removeCreatedEvent(user._id, eventId);

  await del(eventDetailKey(eventId));
  await delPattern("events:list:*");
}

export async function updateEventData(
  eventId: string,
  updatedData: Partial<EventDto>,
) {
  const existing = await eventRepository.findRawById(eventId);
  if (!existing) throw new HttpError(404, "Event not found");

  const country = resolveCountry(
    updatedData.country !== undefined ? updatedData.country : existing.country,
  );
  const countryChanged =
    updatedData.country !== undefined && country !== existing.country;
  const locationChanged =
    updatedData.location !== undefined &&
    updatedData.location !== existing.location;

  let coordinates: ResolvedEventCoordinates;
  const hasExplicit = hasExplicitCoordinateInput(
    updatedData.latitude,
    updatedData.longitude,
  );

  if (hasExplicit) {
    coordinates = await resolveCoordinates({
      country,
      latitude: updatedData.latitude,
      longitude: updatedData.longitude,
      city: updatedData.city,
    });
  } else if (
    locationChanged ||
    countryChanged ||
    typeof existing.latitude !== "number" ||
    typeof existing.longitude !== "number"
  ) {
    coordinates = await resolveCoordinates({
      location:
        updatedData.location !== undefined
          ? updatedData.location
          : existing.location,
      country,
      city: updatedData.city,
    });
  } else {
    coordinates = {
      latitude: existing.latitude,
      longitude: existing.longitude,
    };
    if (existing.city) coordinates.city = existing.city;
    if (
      typeof updatedData.city === "string" &&
      updatedData.city.trim() !== ""
    ) {
      coordinates.city = updatedData.city.trim();
    }
  }

  const update = eventMapper.toUpdateEntity(updatedData, country, coordinates);
  if (updatedData.category) {
    const category = await categoryRepository.findOne(updatedData.category);
    if (!category) throw new HttpError(404, "Category not found");
    update.category = category;
  }
  await eventRepository.updateOneById(eventId, update);
  await del(eventDetailKey(eventId));
  await delPattern("events:list:*");
}

export async function checkEdit(eventId: string, userId: string) {
  const event = await eventRepository.findOneById(eventId);
  if (!event) throw new HttpError(404, "Event not found");
  return String(event.createdBy._id) === String(userId);
}

export async function enforceOwnership(eventId: string, userId: string) {
  const canEdit = await checkEdit(eventId, userId);
  if (!canEdit) throw new HttpError(403, "Forbidden");
}

export async function getOrganizerAvgRating(eventId: string) {
  const event = await eventRepository.findOneById(eventId);
  if (!event) throw new HttpError(404, "Event not found");
  return await ratingRepository.getAverageByOrganizer(event.createdBy._id);
}
