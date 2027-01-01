import isRecord from "../../utils/isRecord";
import eventsData from "./events.json";
import peopleData from "./people.json";

export type CuratedCountry = "AR" | "MX" | "US";
export type CuratedLanguage = "es" | "en";

export interface CuratedPerson {
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  country: CuratedCountry;
  language: CuratedLanguage;
  birthdate: string;
  address: string;
  profile_img?: string;
  preferences: string[];
}

export interface CuratedComment {
  username: string;
  text: string;
}

export interface CuratedRating {
  username: string;
  rating: number;
}

export interface CuratedEvent {
  title: string;
  description: string;
  img: string;
  start_date: string;
  end_date: string;
  location: string;
  city: string;
  country: CuratedCountry;
  latitude: number;
  longitude: number;
  category: string;
  createdBy: string;
  min_age?: number;
  max_age?: number;
  min_to_pay?: number;
  total_to_pay?: number;
  link_to_pay?: string;
  deadline_to_pay?: string;
  attendees: string[];
  comments: CuratedComment[];
  ratings: CuratedRating[];
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value) || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value;
}

function asArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  return value;
}

function requiredString(
  record: Record<string, unknown>,
  field: string,
  label: string,
): string {
  const value = record[field];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label}.${field} must be a non-empty string`);
  }
  return value;
}

function optionalString(
  record: Record<string, unknown>,
  field: string,
  label: string,
): string | undefined {
  const value = record[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(
      `${label}.${field} must be a non-empty string when present`,
    );
  }
  return value;
}

function requiredNumber(
  record: Record<string, unknown>,
  field: string,
  label: string,
): number {
  const value = record[field];
  if (typeof value !== "number" || Number.isNaN(value)) {
    throw new Error(`${label}.${field} must be a number`);
  }
  return value;
}

function optionalNumber(
  record: Record<string, unknown>,
  field: string,
  label: string,
): number | undefined {
  const value = record[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || Number.isNaN(value)) {
    throw new Error(`${label}.${field} must be a number when present`);
  }
  return value;
}

function stringList(
  record: Record<string, unknown>,
  field: string,
  label: string,
): string[] {
  return asArray(record[field], `${label}.${field}`).map((entry, index) => {
    if (typeof entry !== "string" || entry.trim() === "") {
      throw new Error(`${label}.${field}[${index}] must be a non-empty string`);
    }
    return entry;
  });
}

export function parseCountry(value: unknown, label: string): CuratedCountry {
  if (value === "AR" || value === "MX" || value === "US") return value;
  throw new Error(`${label}.country must be AR, MX or US`);
}

export function parseLanguage(value: unknown, label: string): CuratedLanguage {
  if (value === "es" || value === "en") return value;
  throw new Error(`${label}.language must be es or en`);
}

function parsePerson(value: unknown, label: string): CuratedPerson {
  const record = asRecord(value, label);
  const person: CuratedPerson = {
    username: requiredString(record, "username", label),
    email: requiredString(record, "email", label),
    first_name: requiredString(record, "first_name", label),
    last_name: requiredString(record, "last_name", label),
    country: parseCountry(record.country, label),
    language: parseLanguage(record.language, label),
    birthdate: requiredString(record, "birthdate", label),
    address: requiredString(record, "address", label),
    preferences: stringList(record, "preferences", label),
  };
  const profileImg = optionalString(record, "profile_img", label);
  if (profileImg !== undefined) person.profile_img = profileImg;
  return person;
}

function parseComment(value: unknown, label: string): CuratedComment {
  const record = asRecord(value, label);
  return {
    username: requiredString(record, "username", label),
    text: requiredString(record, "text", label),
  };
}

function parseRating(value: unknown, label: string): CuratedRating {
  const record = asRecord(value, label);
  return {
    username: requiredString(record, "username", label),
    rating: requiredNumber(record, "rating", label),
  };
}

function parseEvent(value: unknown, label: string): CuratedEvent {
  const record = asRecord(value, label);
  const event: CuratedEvent = {
    title: requiredString(record, "title", label),
    description: requiredString(record, "description", label),
    img: requiredString(record, "img", label),
    start_date: requiredString(record, "start_date", label),
    end_date: requiredString(record, "end_date", label),
    location: requiredString(record, "location", label),
    city: requiredString(record, "city", label),
    country: parseCountry(record.country, label),
    latitude: requiredNumber(record, "latitude", label),
    longitude: requiredNumber(record, "longitude", label),
    category: requiredString(record, "category", label),
    createdBy: requiredString(record, "createdBy", label),
    attendees: stringList(record, "attendees", label),
    comments: asArray(record.comments, `${label}.comments`).map(
      (entry, index) => parseComment(entry, `${label}.comments[${index}]`),
    ),
    ratings: asArray(record.ratings, `${label}.ratings`).map((entry, index) =>
      parseRating(entry, `${label}.ratings[${index}]`),
    ),
  };

  const minAge = optionalNumber(record, "min_age", label);
  if (minAge !== undefined) event.min_age = minAge;
  const maxAge = optionalNumber(record, "max_age", label);
  if (maxAge !== undefined) event.max_age = maxAge;
  const minToPay = optionalNumber(record, "min_to_pay", label);
  if (minToPay !== undefined) event.min_to_pay = minToPay;
  const totalToPay = optionalNumber(record, "total_to_pay", label);
  if (totalToPay !== undefined) event.total_to_pay = totalToPay;
  const linkToPay = optionalString(record, "link_to_pay", label);
  if (linkToPay !== undefined) event.link_to_pay = linkToPay;
  const deadlineToPay = optionalString(record, "deadline_to_pay", label);
  if (deadlineToPay !== undefined) event.deadline_to_pay = deadlineToPay;

  return event;
}

function parsePeople(raw: unknown): CuratedPerson[] {
  return asArray(raw, "curated people").map((entry, index) =>
    parsePerson(entry, `people[${index}]`),
  );
}

function parseEvents(raw: unknown): CuratedEvent[] {
  return asArray(raw, "curated events").map((entry, index) =>
    parseEvent(entry, `events[${index}]`),
  );
}

export const curatedPeople: CuratedPerson[] = parsePeople(
  peopleData as unknown,
);
export const curatedEvents: CuratedEvent[] = parseEvents(eventsData as unknown);

export function curatedCategoryNames(): string[] {
  const names = new Set<string>();
  for (const event of curatedEvents) names.add(event.category);
  for (const person of curatedPeople) {
    for (const preference of person.preferences) names.add(preference);
  }
  return Array.from(names);
}
