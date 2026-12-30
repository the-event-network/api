import { getOrSet } from "../cache";
import HttpError from "../interfaces/HttpError";
import { normalizeCountry, normalizeLocation } from "../utils/geo";

export interface GeocodeResult {
  latitude: number;
  longitude: number;
  city?: string;
}

const GEOCODE_TTL_SECONDS = 60 * 60 * 24 * 30;
const GEOCODE_TIMEOUT_MS = 5000;
const GEOCODE_ERROR_MESSAGE =
  "Location could not be geocoded; provide latitude and longitude";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function extractCity(entry: Record<string, unknown>): string | undefined {
  if (!isRecord(entry.address)) return undefined;
  const address = entry.address;
  const keys = ["city", "town", "village", "municipality"];
  for (const key of keys) {
    const value = address[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return undefined;
}

function parseFirstResult(data: unknown): GeocodeResult | null {
  if (!Array.isArray(data) || data.length === 0) return null;
  const entry: unknown = data[0];
  if (!isRecord(entry)) return null;
  const latitude = Number(entry.lat);
  const longitude = Number(entry.lon);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }
  const result: GeocodeResult = { latitude, longitude };
  const city = extractCity(entry);
  if (city) result.city = city;
  return result;
}

async function requestNominatim(
  location: string,
  country: string,
): Promise<GeocodeResult | null> {
  const userAgent = process.env.GEOCODER_USER_AGENT;
  if (!userAgent) return null;
  const contact = process.env.GEOCODER_CONTACT_EMAIL;
  const headerValue = contact ? `${userAgent} (${contact})` : userAgent;
  const url =
    "https://nominatim.openstreetmap.org/search" +
    `?format=json&limit=1&countrycodes=${encodeURIComponent(country)}` +
    `&q=${encodeURIComponent(location)}`;

  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": headerValue,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(GEOCODE_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    return parseFirstResult(data);
  } catch (err) {
    return null;
  }
}

export async function geocodeLocation(
  location: string,
  countryInput: string,
): Promise<GeocodeResult> {
  const country = normalizeCountry(countryInput);
  const trimmedLocation = typeof location === "string" ? location.trim() : "";
  if (!country || trimmedLocation === "") {
    throw new HttpError(400, GEOCODE_ERROR_MESSAGE);
  }
  const cacheKey = `geo:geocode:${country}:${normalizeLocation(trimmedLocation)}`;
  return getOrSet(cacheKey, GEOCODE_TTL_SECONDS, async () => {
    const result = await requestNominatim(trimmedLocation, country);
    if (!result) throw new HttpError(400, GEOCODE_ERROR_MESSAGE);
    return result;
  });
}
