import "../config/loadEnv";
import { Types } from "mongoose";
import redisClient from "../cache/client";
import { Event } from "../models";
import { geocodeLocation } from "../services/geocoder.service";
import { normalizeCountry, parseExplicitCoordinates } from "../utils/geo";
import { printError, printLine } from "../utils/cli";
import { DEFAULT_MONGODB_URI, withMongoConnection } from "./mongoConnection";

export const BACKFILL_FALLBACK_COORDS = {
  country: "MX",
  latitude: 19.0414,
  longitude: -98.2063,
  city: "Puebla",
};

export interface MigrateGeoOptions {
  dryRun?: boolean;
  uri?: string;
  defaultCountry?: string;
  throttleMs?: number;
}

export interface MigrateGeoResult {
  scanned: number;
  updated: number;
  skipped: number;
  failed: number;
  dryRun: boolean;
}

type Outcome = "updated" | "would-update" | "skipped" | "failed";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface MissingGeoEvent {
  _id: Types.ObjectId;
  title: string;
  location?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
  city?: string;
}

function missingGeoFilter(): Record<string, unknown> {
  return {
    $or: [
      { country: { $exists: false } },
      { country: null },
      { country: "" },
      { latitude: { $exists: false } },
      { latitude: null },
      { longitude: { $exists: false } },
      { longitude: null },
    ],
  };
}

async function connectRedis(): Promise<boolean> {
  try {
    await redisClient.connect();
    return true;
  } catch (err) {
    printLine("Redis unavailable for migrator; geocode cache disabled");
    return false;
  }
}

export async function migrateGeo(
  options: MigrateGeoOptions = {},
): Promise<MigrateGeoResult> {
  const dryRun = options.dryRun ?? false;
  const uri = options.uri ?? process.env.MONGODB_URI ?? DEFAULT_MONGODB_URI;
  const defaultCountryRaw =
    options.defaultCountry ??
    process.env.GEO_BACKFILL_DEFAULT_COUNTRY ??
    BACKFILL_FALLBACK_COORDS.country;
  const defaultCountry = normalizeCountry(defaultCountryRaw);
  if (!defaultCountry) {
    throw new Error("Invalid GEO_BACKFILL_DEFAULT_COUNTRY");
  }
  const configuredThrottle =
    options.throttleMs ?? Number(process.env.GEOCODER_THROTTLE_MS ?? 1100);
  const throttleMs = Number.isFinite(configuredThrottle)
    ? Math.max(0, configuredThrottle)
    : 1100;

  const redisConnected = await connectRedis();
  try {
    return await withMongoConnection(uri, async () => {
      const events = (await Event.find(missingGeoFilter())
        .select("_id title location country latitude longitude city")
        .sort({ _id: 1 })
        .lean()) as unknown as MissingGeoEvent[];

      const summary: MigrateGeoResult = {
        scanned: events.length,
        updated: 0,
        skipped: 0,
        failed: 0,
        dryRun,
      };
      let lastGeocodeAt = 0;

      for (const event of events) {
        const existingCountry = normalizeCountry(event.country);
        const country = existingCountry ?? defaultCountry;
        const existingCoordinates = parseExplicitCoordinates(
          event.latitude,
          event.longitude,
        );

        let latitude: number;
        let longitude: number;
        let city: string | undefined = event.city;
        let source: "existing" | "geocoded" | "fallback";

        if (existingCoordinates) {
          latitude = existingCoordinates.latitude;
          longitude = existingCoordinates.longitude;
          source = "existing";
        } else {
          if (throttleMs > 0) {
            const elapsed = Date.now() - lastGeocodeAt;
            if (lastGeocodeAt > 0 && elapsed < throttleMs) {
              await sleep(throttleMs - elapsed);
            }
          }
          lastGeocodeAt = Date.now();
          try {
            const result = await geocodeLocation(event.location ?? "", country);
            latitude = result.latitude;
            longitude = result.longitude;
            if (!city && result.city) city = result.city;
            source = "geocoded";
          } catch (err) {
            latitude = BACKFILL_FALLBACK_COORDS.latitude;
            longitude = BACKFILL_FALLBACK_COORDS.longitude;
            if (!city) city = BACKFILL_FALLBACK_COORDS.city;
            source = "fallback";
          }
        }

        const update: Record<string, unknown> = {};
        if (!existingCountry) update.country = country;
        if (!existingCoordinates) {
          update.latitude = latitude;
          update.longitude = longitude;
        }
        if (!event.city && city) update.city = city;

        let outcome: Outcome;
        if (Object.keys(update).length === 0) {
          outcome = "skipped";
          summary.skipped += 1;
        } else {
          try {
            if (!dryRun) {
              await Event.updateOne({ _id: event._id }, { $set: update });
            }
            outcome = dryRun ? "would-update" : "updated";
            summary.updated += 1;
          } catch (err) {
            outcome = "failed";
            summary.failed += 1;
          }
        }

        printLine(
          `Event ${event.title}: ${outcome} (${country} ${latitude.toFixed(4)}, ${longitude.toFixed(4)}, ${source})`,
        );
      }

      printLine(
        `Summary: scanned=${summary.scanned} updated=${summary.updated} skipped=${summary.skipped} failed=${summary.failed} dryRun=${summary.dryRun}`,
      );

      return summary;
    });
  } finally {
    if (redisConnected) {
      try {
        await redisClient.quit();
      } catch (err) {
        printLine("Redis disconnect failed after migrator run");
      }
    }
  }
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  try {
    await migrateGeo({ dryRun });
  } catch (err) {
    printError(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}

if (require.main === module) {
  void main();
}
