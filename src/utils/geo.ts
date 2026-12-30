import { isISO31661Alpha2 } from "validator";

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface GeoPoint extends Coordinates {
  country: string;
  city?: string;
}

export interface EventLocation {
  start_date: Date | string;
  latitude?: number;
  longitude?: number;
}

export function normalizeCountry(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  if (!isISO31661Alpha2(code)) return null;
  return code;
}

export function toCoordinate(
  value: unknown,
  min: number,
  max: number,
): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= min && value <= max
      ? value
      : null;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= min && parsed <= max
      ? parsed
      : null;
  }
  return null;
}

export function parseExplicitCoordinates(
  latitude: unknown,
  longitude: unknown,
): Coordinates | null {
  if (latitude === undefined || latitude === null) return null;
  if (longitude === undefined || longitude === null) return null;
  const lat = toCoordinate(latitude, -90, 90);
  const lng = toCoordinate(longitude, -180, 180);
  if (lat === null || lng === null) return null;
  return { latitude: lat, longitude: lng };
}

export function hasExplicitCoordinateInput(
  latitude: unknown,
  longitude: unknown,
): boolean {
  return (
    (latitude !== undefined && latitude !== null) ||
    (longitude !== undefined && longitude !== null)
  );
}

export function haversineKm(a: Coordinates, b: Coordinates): number {
  const earthRadiusKm = 6371;
  const toRad = (degrees: number): number => (degrees * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadiusKm * Math.asin(Math.sqrt(h));
}

export function roundCoordinate(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function normalizeLocation(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function startTime(event: EventLocation): number {
  const date = event.start_date;
  const time = date instanceof Date ? date.getTime() : new Date(date).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function hasEventCoordinates(
  event: EventLocation,
): event is EventLocation & Coordinates {
  return (
    typeof event.latitude === "number" &&
    Number.isFinite(event.latitude) &&
    typeof event.longitude === "number" &&
    Number.isFinite(event.longitude)
  );
}

export function sortEventsByDistance<T extends EventLocation>(
  events: T[],
  origin: Coordinates | null,
): Array<T & { distanceKm?: number }> {
  const withDistance: Array<T & { distanceKm?: number }> = events.map(
    (event) => {
      if (origin && hasEventCoordinates(event)) {
        return {
          ...event,
          distanceKm: haversineKm(origin, {
            latitude: event.latitude,
            longitude: event.longitude,
          }),
        };
      }
      return { ...event };
    },
  );

  return withDistance.sort((a, b) => {
    const aDistance = typeof a.distanceKm === "number";
    const bDistance = typeof b.distanceKm === "number";
    if (aDistance && bDistance && a.distanceKm !== b.distanceKm) {
      return (a.distanceKm as number) - (b.distanceKm as number);
    }
    if (aDistance !== bDistance) return aDistance ? -1 : 1;
    return startTime(a) - startTime(b);
  });
}
