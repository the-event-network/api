import { Request } from "express";
import { resolveRequestGeo } from "../utils/geoIp";
import { Coordinates, roundCoordinate } from "../utils/geo";

export type GeoSource = "profile" | "ip" | "none";

export interface GeoContext {
  country: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  source: GeoSource;
}

export interface GeoCacheKey {
  country: string | null;
  latitude: number | null;
  longitude: number | null;
}

export function resolveGeoContext(req: Request): GeoContext {
  const ipGeo = resolveRequestGeo(req);
  const authUser = req.user;

  if (authUser && authUser.country) {
    return {
      country: authUser.country,
      city: ipGeo ? (ipGeo.city ?? null) : null,
      latitude: ipGeo ? ipGeo.latitude : null,
      longitude: ipGeo ? ipGeo.longitude : null,
      source: "profile",
    };
  }

  if (ipGeo) {
    return {
      country: ipGeo.country,
      city: ipGeo.city ?? null,
      latitude: ipGeo.latitude,
      longitude: ipGeo.longitude,
      source: "ip",
    };
  }

  return {
    country: null,
    city: null,
    latitude: null,
    longitude: null,
    source: "none",
  };
}

export function geoCacheKey(geo: GeoContext): GeoCacheKey {
  return {
    country: geo.country,
    latitude: geo.latitude === null ? null : roundCoordinate(geo.latitude),
    longitude: geo.longitude === null ? null : roundCoordinate(geo.longitude),
  };
}

export function geoOrigin(geo: GeoContext): Coordinates | null {
  if (geo.latitude === null || geo.longitude === null) return null;
  return { latitude: geo.latitude, longitude: geo.longitude };
}

export function geoMeta(geo: GeoContext): GeoContext {
  return {
    country: geo.country,
    city: geo.city,
    latitude: geo.latitude,
    longitude: geo.longitude,
    source: geo.source,
  };
}
