import bcrypt from "bcrypt";
import { Types } from "mongoose";
import request from "supertest";
import { createApp } from "../src/app";
import { generateToken } from "../src/config/tokens";
import seedData from "../src/seeder/data.json";
import { assertSeedAllowed } from "../src/seeder/guard";
import { disableSeedUsers } from "../src/scripts/disable-seed-users";
import {
  migrateGeo,
  BACKFILL_FALLBACK_COORDS,
} from "../src/scripts/migrate-geo";
import { geocodeLocation } from "../src/services/geocoder.service";
import HttpError from "../src/interfaces/HttpError";
import { Category, Event, User } from "../src/models";
import { clearTestDb, closeTestDb, connectTestDb } from "./helpers/db";
import {
  bearer,
  createCategory,
  createTestEvent,
  createUser,
} from "./helpers/factories";

jest.mock("../src/services/geocoder.service", () => ({
  geocodeLocation: jest.fn(),
}));

const geocodeMock = geocodeLocation as jest.MockedFunction<
  typeof geocodeLocation
>;

describe("ops scripts and seeder guards", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    geocodeMock.mockReset();
  });

  it("refuses destructive seeding without ALLOW_DESTRUCTIVE_SEED=1 and --confirm-drop", () => {
    expect(() =>
      assertSeedAllowed({ env: { ALLOW_DESTRUCTIVE_SEED: "1" } }),
    ).toThrow("--confirm-drop");
    expect(() =>
      assertSeedAllowed({ env: { ALLOW_DESTRUCTIVE_SEED: "1" } }),
    ).toThrow("ALLOW_DESTRUCTIVE_SEED=1");
    expect(() => assertSeedAllowed({ env: {}, confirmDrop: true })).toThrow(
      "ALLOW_DESTRUCTIVE_SEED=1",
    );
    expect(() =>
      assertSeedAllowed({
        env: { NODE_ENV: "production", ALLOW_DESTRUCTIVE_SEED: "0" },
        confirmDrop: true,
      }),
    ).toThrow();
    expect(() =>
      assertSeedAllowed({ env: { NODE_ENV: "production" } }),
    ).toThrow();
    expect(() =>
      assertSeedAllowed({
        env: { ALLOW_DESTRUCTIVE_SEED: "1" },
        confirmDrop: true,
      }),
    ).not.toThrow();
    expect(() =>
      assertSeedAllowed({
        env: { NODE_ENV: "development", ALLOW_DESTRUCTIVE_SEED: "1" },
        confirmDrop: true,
      }),
    ).not.toThrow();
  });

  it("ships seed data with geo and user locale fields", () => {
    for (const user of seedData.users) {
      expect(user.country).toBe("MX");
      expect(["en", "es"]).toContain(user.language);
    }
    for (const event of seedData.events) {
      expect(event.country).toBe("MX");
      expect(typeof event.latitude).toBe("number");
      expect(typeof event.longitude).toBe("number");
      expect(event.city).toBe("Puebla");
      expect(typeof event.country).toBe("string");
    }
  });

  it("disables seed accounts with dry-run and apply idempotently", async () => {
    const seedUser = await User.create({
      username: "johndoe",
      email: "johndoe@example.com",
      password: "SeedPass1!",
    });
    const exampleUser = await User.create({
      username: "other_example",
      email: "other_example@example.com",
      password: "SeedPass1!",
    });
    const realUser = await createUser({
      username: "realuser",
      email: "real@real-domain.com",
    });
    const event = await createTestEvent({
      createdBy: String(seedUser._id),
      country: "MX",
    });

    const dryRun = await disableSeedUsers({ dryRun: true });
    expect(dryRun).toEqual({ matched: 2, updated: 2, dryRun: true });
    const dryStored = await User.findById(seedUser._id).select(
      "+password +salt",
    );
    expect(dryStored?.disabled).toBe(false);
    expect(await bcrypt.compare("SeedPass1!", dryStored?.password ?? "")).toBe(
      true,
    );

    const applied = await disableSeedUsers({ dryRun: false });
    expect(applied).toEqual({ matched: 2, updated: 2, dryRun: false });
    const disabledSeed = await User.findById(seedUser._id).select(
      "+password +salt",
    );
    const disabledExample = await User.findById(exampleUser._id).select(
      "+password +salt",
    );
    expect(disabledSeed?.disabled).toBe(true);
    expect(disabledExample?.disabled).toBe(true);
    expect(
      await bcrypt.compare("SeedPass1!", disabledSeed?.password ?? ""),
    ).toBe(false);
    expect(
      await bcrypt.compare("SeedPass1!", disabledExample?.password ?? ""),
    ).toBe(false);

    const realStored = await User.findById(realUser.user._id).select(
      "+password +salt",
    );
    expect(realStored?.disabled).toBe(false);
    expect(
      await bcrypt.compare(realUser.password, realStored?.password ?? ""),
    ).toBe(true);
    expect(await Event.findById(event._id)).not.toBeNull();

    const secondRun = await disableSeedUsers({ dryRun: false });
    expect(secondRun).toEqual({ matched: 2, updated: 0, dryRun: false });
  });

  it("rejects old tokens and logins of seed users disabled by disableSeedUsers", async () => {
    const seedUser = await User.create({
      username: "johndoe",
      email: "johndoe@example.com",
      password: "Jd-123456",
      country: "MX",
      language: "es",
    });
    const token = generateToken({
      _id: String(seedUser._id),
      username: seedUser.username,
      country: "MX",
    });
    const app = createApp();

    const before = await request(app).get("/api/users/me").set(bearer(token));
    expect(before.status).toBe(200);

    const disabled = await disableSeedUsers({ dryRun: false });
    expect(disabled).toEqual({ matched: 1, updated: 1, dryRun: false });

    const me = await request(app).get("/api/users/me").set(bearer(token));
    expect(me.status).toBe(401);
    expect(me.body).toEqual({ message: "Unauthorized" });

    const login = await request(app)
      .post("/api/auth/login")
      .send({ username: "johndoe", password: "Jd-123456" });
    expect(login.status).toBe(401);

    const geo = await request(app).get("/api/geo").set(bearer(token));
    expect(geo.status).toBe(200);
    expect(geo.body.source).toBe("none");
    expect(geo.body.country).toBeNull();
    expect(JSON.stringify(geo.body)).not.toContain(String(seedUser._id));
  });

  it("backfills legacy events with migrate:geo dry-run and apply", async () => {
    const owner = await createUser();
    const category = await createCategory("Legacy");
    const today = new Date("2030-01-01T12:00:00.000Z");
    const end = new Date("2030-01-01T14:00:00.000Z");
    const base = {
      description: "Legacy event",
      start_date: today,
      end_date: end,
      createdBy: owner.user._id,
      private: false,
      comments: [],
      ratings: [],
      users: [],
    };
    await Event.collection.insertOne({
      ...base,
      title: "Legacy Success",
      location: "Zocalo",
    });
    await Event.collection.insertOne({
      ...base,
      title: "Legacy Fallback",
      location: "Nowhere",
    });
    await Event.collection.insertOne({
      ...base,
      title: "Legacy Existing Coords",
      location: "Somewhere",
      latitude: -34.6037,
      longitude: -58.3816,
    });
    const complete = await createTestEvent({
      title: "Complete Event",
      createdBy: String(owner.user._id),
      country: "MX",
    });

    geocodeMock.mockImplementation(async (location: string) => {
      if (location === "Zocalo") {
        return { latitude: 19.4326, longitude: -99.1332, city: "CDMX" };
      }
      throw new HttpError(
        400,
        "Location could not be geocoded; provide latitude and longitude",
      );
    });

    const dryRun = await migrateGeo({ dryRun: true, throttleMs: 0 });
    expect(dryRun).toEqual({
      scanned: 3,
      updated: 3,
      skipped: 0,
      failed: 0,
      dryRun: true,
    });
    expect(geocodeMock).toHaveBeenCalledTimes(2);
    const stillMissing = await Event.collection.findOne({
      title: "Legacy Success",
    });
    expect(stillMissing?.country).toBeUndefined();
    expect(stillMissing?.latitude).toBeUndefined();

    const applied = await migrateGeo({ dryRun: false, throttleMs: 0 });
    expect(applied).toEqual({
      scanned: 3,
      updated: 3,
      skipped: 0,
      failed: 0,
      dryRun: false,
    });
    const success = await Event.collection.findOne({ title: "Legacy Success" });
    expect(success?.country).toBe("MX");
    expect(success?.latitude).toBeCloseTo(19.4326);
    expect(success?.longitude).toBeCloseTo(-99.1332);
    expect(success?.city).toBe("CDMX");

    const fallback = await Event.collection.findOne({
      title: "Legacy Fallback",
    });
    expect(fallback?.country).toBe("MX");
    expect(fallback?.latitude).toBeCloseTo(BACKFILL_FALLBACK_COORDS.latitude);
    expect(fallback?.longitude).toBeCloseTo(BACKFILL_FALLBACK_COORDS.longitude);
    expect(fallback?.city).toBe("Puebla");

    const existingCoords = await Event.collection.findOne({
      title: "Legacy Existing Coords",
    });
    expect(existingCoords?.country).toBe("MX");
    expect(existingCoords?.latitude).toBeCloseTo(-34.6037);
    expect(existingCoords?.longitude).toBeCloseTo(-58.3816);

    const completeStored = await Event.findById(complete._id);
    expect(completeStored?.latitude).toBe(19.0414);
    expect(await Event.countDocuments()).toBe(4);
    expect(await Category.countDocuments()).toBe(1);
    expect(await User.countDocuments()).toBe(1);

    const secondRun = await migrateGeo({ dryRun: false, throttleMs: 0 });
    expect(secondRun).toEqual({
      scanned: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
      dryRun: false,
    });
  });
});
