import { isIP } from "node:net";
import { Request } from "express";
import { lookup } from "geoip-lite";
import { GeoPoint, normalizeCountry } from "./geo";

export function normalizeIp(ip: string): string {
  const trimmed = ip.trim();
  if (trimmed.toLowerCase().startsWith("::ffff:")) return trimmed.slice(7);
  return trimmed;
}

function isPrivateIpv4(ip: string): boolean {
  const octets = ip.split(".").map(Number);
  if (octets.length !== 4 || octets.some((value) => Number.isNaN(value))) {
    return true;
  }
  const [a, b] = octets;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const value = ip.toLowerCase();
  if (value === "::1" || value === "::") return true;
  if (
    value.startsWith("fe80") ||
    value.startsWith("fc") ||
    value.startsWith("fd")
  ) {
    return true;
  }
  if (value.startsWith("ff")) return true;
  if (value.startsWith("2001:db8")) return true;
  return false;
}

export function isPublicIp(ip: string): boolean {
  const normalized = normalizeIp(ip);
  const version = isIP(normalized);
  if (version === 4) return !isPrivateIpv4(normalized);
  if (version === 6) return !isPrivateIpv6(normalized);
  return false;
}

function headerValue(value: string | string[] | undefined): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return null;
}

function publicIpFromValue(value: string | null): string | null {
  if (!value) return null;
  const normalized = normalizeIp(value);
  return isPublicIp(normalized) ? normalized : null;
}

function firstPublicForwardedIp(header: string | null): string | null {
  if (!header) return null;
  for (const entry of header.split(",")) {
    const ip = publicIpFromValue(entry);
    if (ip) return ip;
  }
  return null;
}

export function resolveClientIp(req: Request): string | null {
  const netlifyIp = publicIpFromValue(
    headerValue(req.headers["x-nf-client-connection-ip"]),
  );
  if (netlifyIp) return netlifyIp;

  const requestIp = publicIpFromValue(req.ip ?? null);
  if (requestIp) return requestIp;

  return firstPublicForwardedIp(headerValue(req.headers["x-forwarded-for"]));
}

export function lookupIp(ip: string): GeoPoint | null {
  if (!isPublicIp(ip)) return null;
  const result = lookup(normalizeIp(ip));
  if (!result) return null;
  const country = normalizeCountry(result.country);
  if (!country) return null;
  const point: GeoPoint = {
    country,
    latitude: result.ll[0],
    longitude: result.ll[1],
  };
  if (result.city) point.city = result.city;
  return point;
}

export function resolveRequestGeo(req: Request): GeoPoint | null {
  const ip = resolveClientIp(req);
  if (!ip) return null;
  return lookupIp(ip);
}
