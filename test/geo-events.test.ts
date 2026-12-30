import request from "supertest";
import { Types } from "mongoose";
import { lookup } from "geoip-lite";
import { createApp } from "../src/app";
import { Event, User } from "../src/models";
import { clearTestDb, closeTestDb, connectTestDb } from "./helpers/db";
import {
  bearer,
  createCategory,
  createTestEvent,
  createUser,
  uniqueSuffix,
} from "./helpers/factories";

jest.mock("geoip-lite", () => ({ lookup: jest.fn() }));

const lookupMock = lookup as jest.MockedFunction<typeof lookup>;

interface GeoResult {
  range: [number, number];
  country: string;
  region: string;
  eu: "1" | "0";
  timezone: string;
  city: string;
  ll: [number, number];
  metro: number;
  area: number;
}

function geoResult(
  country: string,
  city: string,
  latitude: number,
  longitude: number,
): GeoResult {
  return {
    range: [0, 0],
    country,
    region: "",
    eu: "0",
    timezone: "UTC",
    city,
    ll: [latitude, longitude],
    metro: 0,
    area: 1,
  };
}

function mockFetchJson(data: unknown): void {
  const fetchMock = globalThis.fetch as jest.MockedFunction<typeof fetch>;
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => data,
  } as unknown as Response);
}

async function createEventViaApi(
  app: ReturnType<typeof createApp>,
  token: string,
  categoryId: string,
  overrides: Record<string, unknown> = {},
) {
  const suffix = uniqueSuffix();
  return request(app)
    .post("/api/events")
    .set(bearer(token))
    .send({
      title: `Event ${suffix}`,
      description: "Test event",
      location: "Puebla Centro",
      country: "MX",
      latitude: 19.0414,
      longitude: -98.2063,
      city: "Puebla",
      start_date: "2030-01-01T12:00:00.000Z",
      end_date: "2030-01-01T14:00:00.000Z",
      category: categoryId,
      ...overrides,
    });
}

describe("geo and country-aware events", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    lookupMock.mockReset();
    lookupMock.mockImplementation((ip: string | number) => {
      const value = String(ip);
      if (value === "8.8.8.8")
        return geoResult("MX", "Puebla", 19.0414, -98.2063);
      if (value === "200.1.2.3") {
        return geoResult("AR", "Buenos Aires", -34.6037, -58.3816);
      }
      return null;
    });
  });

  describe("GET /api/geo", () => {
    it("resolves none, ip and profile sources without exposing the IP", async () => {
      const { token: arToken } = await createUser({ country: "AR" });
      const { token: noCountryToken } = await createUser();
      const app = createApp();

      const none = await request(app).get("/api/geo");
      expect(none.status).toBe(200);
      expect(none.body).toEqual({
        country: null,
        city: null,
        latitude: null,
        longitude: null,
        source: "none",
      });

      const byIp = await request(app)
        .get("/api/geo")
        .set("X-Forwarded-For", "8.8.8.8");
      expect(byIp.status).toBe(200);
      expect(byIp.body).toEqual({
        country: "MX",
        city: "Puebla",
        latitude: 19.0414,
        longitude: -98.2063,
        source: "ip",
      });
      expect(JSON.stringify(byIp.body)).not.toContain("8.8.8.8");

      const byNetlifyHeader = await request(app)
        .get("/api/geo")
        .set("x-nf-client-connection-ip", "200.1.2.3");
      expect(byNetlifyHeader.status).toBe(200);
      expect(byNetlifyHeader.body.country).toBe("AR");
      expect(byNetlifyHeader.body.source).toBe("ip");

      const privateIp = await request(app)
        .get("/api/geo")
        .set("X-Forwarded-For", "10.0.0.5");
      expect(privateIp.body.source).toBe("none");

      const byProfile = await request(app)
        .get("/api/geo")
        .set("X-Forwarded-For", "8.8.8.8")
        .set(bearer(arToken));
      expect(byProfile.status).toBe(200);
      expect(byProfile.body).toEqual({
        country: "AR",
        city: "Puebla",
        latitude: 19.0414,
        longitude: -98.2063,
        source: "profile",
      });

      const profileWithoutCountry = await request(app)
        .get("/api/geo")
        .set("X-Forwarded-For", "8.8.8.8")
        .set(bearer(noCountryToken));
      expect(profileWithoutCountry.body.country).toBe("MX");
      expect(profileWithoutCountry.body.source).toBe("ip");

      const badToken = await request(app)
        .get("/api/geo")
        .set("X-Forwarded-For", "8.8.8.8")
        .set(bearer("invalid"));
      expect(badToken.status).toBe(200);
      expect(badToken.body.source).toBe("ip");

      const previousTrustProxy = process.env.TRUST_PROXY;
      process.env.TRUST_PROXY = "false";
      try {
        const directApp = createApp();
        const firstNoData = await request(directApp)
          .get("/api/geo")
          .set("X-Forwarded-For", "198.51.100.10, 8.8.8.8");
        expect(firstNoData.status).toBe(200);
        expect(firstNoData.body.source).toBe("none");

        const firstPublic = await request(directApp)
          .get("/api/geo")
          .set("X-Forwarded-For", "10.0.0.5, 200.1.2.3, 8.8.8.8");
        expect(firstPublic.status).toBe(200);
        expect(firstPublic.body.country).toBe("AR");
        expect(firstPublic.body.source).toBe("ip");
      } finally {
        if (previousTrustProxy === undefined) {
          delete process.env.TRUST_PROXY;
        } else {
          process.env.TRUST_PROXY = previousTrustProxy;
        }
      }
    });
  });

  describe("event validation and geocoding", () => {
    it("validates country and explicit coordinates and skips geocoding when provided", async () => {
      const { token } = await createUser();
      const category = await createCategory();
      const app = createApp();

      const missingCountry = await createEventViaApi(
        app,
        token,
        category.name,
        { country: undefined },
      );
      expect(missingCountry.status).toBe(400);
      expect(missingCountry.body).toEqual({ message: "Invalid country code" });

      const invalidCountry = await createEventViaApi(
        app,
        token,
        category.name,
        { country: "ZZ" },
      );
      expect(invalidCountry.status).toBe(400);
      expect(invalidCountry.body).toEqual({ message: "Invalid country code" });

      const invalidCoords = await createEventViaApi(app, token, category.name, {
        latitude: 200,
        longitude: 10,
      });
      expect(invalidCoords.status).toBe(400);
      expect(invalidCoords.body).toEqual({ message: "Invalid coordinates" });

      const partialCoords = await createEventViaApi(app, token, category.name, {
        latitude: 19.1,
        longitude: undefined,
      });
      expect(partialCoords.status).toBe(400);
      expect(partialCoords.body).toEqual({ message: "Invalid coordinates" });

      const created = await createEventViaApi(app, token, category.name, {
        country: "mx",
        latitude: 19.1,
        longitude: -98.2,
        city: "Puebla",
      });
      expect(created.status).toBe(201);
      expect(created.body.country).toBe("MX");
      expect(created.body.latitude).toBe(19.1);
      expect(created.body.longitude).toBe(-98.2);
      expect(created.body.city).toBe("Puebla");
      expect(JSON.stringify(created.body)).not.toContain("@");

      const fetchMock = globalThis.fetch as jest.MockedFunction<typeof fetch>;
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("geocodes through Nominatim, caches by country and location, and reports failures", async () => {
      const { token } = await createUser();
      const category = await createCategory();
      const app = createApp();

      mockFetchJson([
        {
          lat: "19.4326",
          lon: "-99.1332",
          address: { city: "CDMX" },
        },
      ]);

      const first = await createEventViaApi(app, token, category.name, {
        location: "Zocalo",
        latitude: undefined,
        longitude: undefined,
        city: undefined,
      });
      expect(first.status).toBe(201);
      expect(first.body.country).toBe("MX");
      expect(first.body.latitude).toBeCloseTo(19.4326);
      expect(first.body.longitude).toBeCloseTo(-99.1332);
      expect(first.body.city).toBe("CDMX");

      const fetchMock = globalThis.fetch as jest.MockedFunction<typeof fetch>;
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const url = String(fetchMock.mock.calls[0][0]);
      expect(url).toBe(
        "https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=MX&q=Zocalo",
      );
      const init = fetchMock.mock.calls[0][1];
      const headers = init?.headers as Record<string, string>;
      expect(headers["User-Agent"]).toContain("the-event-network-test/1.0");
      expect(headers["User-Agent"]).toContain("test@theeventnetwork.test");

      const second = await createEventViaApi(app, token, category.name, {
        location: " zocalo ",
        latitude: undefined,
        longitude: undefined,
      });
      expect(second.status).toBe(201);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => [],
      } as unknown as Response);
      const failure = await createEventViaApi(app, token, category.name, {
        location: "Nowhere",
        latitude: undefined,
        longitude: undefined,
      });
      expect(failure.status).toBe(400);
      expect(failure.body).toEqual({
        message:
          "Location could not be geocoded; provide latitude and longitude",
      });

      fetchMock.mockRejectedValue(new Error("timeout"));
      const emptyResult = await createEventViaApi(app, token, category.name, {
        location: "Empty Result",
        latitude: undefined,
        longitude: undefined,
      });
      expect(emptyResult.status).toBe(400);
      expect(emptyResult.body).toEqual({
        message:
          "Location could not be geocoded; provide latitude and longitude",
      });
    });

    it("re-geocodes on update when location changes and accepts explicit coordinates", async () => {
      const { token } = await createUser();
      const category = await createCategory();
      const app = createApp();

      const created = await createEventViaApi(app, token, category.name);
      expect(created.status).toBe(201);
      const eventId = String(created.body._id);

      mockFetchJson([{ lat: "20.6597", lon: "-103.3496" }]);
      const updated = await request(app)
        .put(`/api/events/${eventId}`)
        .set(bearer(token))
        .send({ location: "Guadalajara Centro" });
      expect(updated.status).toBe(201);
      const fetchMock = globalThis.fetch as jest.MockedFunction<typeof fetch>;
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const detail = await request(app).get(`/api/events/${eventId}`);
      expect(detail.status).toBe(200);
      expect(detail.body.latitude).toBeCloseTo(20.6597);
      expect(detail.body.longitude).toBeCloseTo(-103.3496);
      expect(detail.body.location).toBe("Guadalajara Centro");
      expect(detail.body.country).toBe("MX");

      const explicit = await request(app)
        .put(`/api/events/${eventId}`)
        .set(bearer(token))
        .send({ location: "Otro Lugar", latitude: 10, longitude: 20 });
      expect(explicit.status).toBe(201);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const detailExplicit = await request(app).get(`/api/events/${eventId}`);
      expect(detailExplicit.body.latitude).toBe(10);
      expect(detailExplicit.body.longitude).toBe(20);

      const badCountry = await request(app)
        .put(`/api/events/${eventId}`)
        .set(bearer(token))
        .send({ country: "ZZ" });
      expect(badCountry.status).toBe(400);
      expect(badCountry.body).toEqual({ message: "Invalid country code" });

      const badCoords = await request(app)
        .put(`/api/events/${eventId}`)
        .set(bearer(token))
        .send({ latitude: 91, longitude: 0 });
      expect(badCoords.status).toBe(400);
      expect(badCoords.body).toEqual({ message: "Invalid coordinates" });
    });
  });

  it("validates event ids on enroll and stop-participating", async () => {
    const user = await createUser();
    const app = createApp();

    const badEnroll = await request(app)
      .post("/api/events/enroll")
      .set(bearer(user.token))
      .send({ eventId: "not-an-event-id" });
    expect(badEnroll.status).toBe(400);

    const missingEnroll = await request(app)
      .post("/api/events/enroll")
      .set(bearer(user.token))
      .send({ eventId: new Types.ObjectId().toString() });
    expect(missingEnroll.status).toBe(404);

    const badStop = await request(app)
      .delete("/api/events/stop-participating/not-an-event-id")
      .set(bearer(user.token));
    expect(badStop.status).toBe(400);
  });

  describe("feed filtering and distance ordering", () => {
    it("filters strictly by IP country, orders by Haversine and puts coord-less last", async () => {
      const owner = await createUser();
      const app = createApp();

      await createTestEvent({
        title: "Near MX",
        createdBy: String(owner.user._id),
        country: "MX",
        latitude: 19.05,
        longitude: -98.21,
        start_date: new Date("2030-03-01T12:00:00.000Z"),
      });
      await createTestEvent({
        title: "Far MX",
        createdBy: String(owner.user._id),
        country: "MX",
        latitude: 20.6597,
        longitude: -103.3496,
        start_date: new Date("2030-02-01T12:00:00.000Z"),
      });
      await Event.collection.insertOne({
        title: "Coordless MX",
        description: "Legacy event",
        location: "Unknown",
        country: "MX",
        start_date: new Date("2029-12-01T12:00:00.000Z"),
        end_date: new Date("2029-12-01T13:00:00.000Z"),
        createdBy: owner.user._id,
        private: false,
        comments: [],
        ratings: [],
        users: [],
      });
      await createTestEvent({
        title: "Argentina Event",
        createdBy: String(owner.user._id),
        country: "AR",
        latitude: -34.6037,
        longitude: -58.3816,
        start_date: new Date("2030-01-01T12:00:00.000Z"),
      });
      await createTestEvent({
        title: "Private MX",
        createdBy: String(owner.user._id),
        country: "MX",
        latitude: 19.0414,
        longitude: -98.2063,
        private: true,
      });

      const byIp = await request(app)
        .get("/api/events")
        .set("X-Forwarded-For", "8.8.8.8");
      expect(byIp.status).toBe(200);
      expect(byIp.body.total).toBe(3);
      expect(byIp.body.meta).toEqual({
        country: "MX",
        city: "Puebla",
        latitude: 19.0414,
        longitude: -98.2063,
        source: "ip",
      });
      expect(
        byIp.body.data.map((event: { title: string }) => event.title),
      ).toEqual(["Near MX", "Far MX", "Coordless MX"]);
      expect(typeof byIp.body.data[0].distanceKm).toBe("number");
      expect(typeof byIp.body.data[1].distanceKm).toBe("number");
      expect(byIp.body.data[0].distanceKm).toBeLessThan(
        byIp.body.data[1].distanceKm,
      );
      expect(byIp.body.data[2].distanceKm).toBeUndefined();
      expect(byIp.body.data[0].country).toBe("MX");
      expect(byIp.body.data[0].latitude).toBe(19.05);
      expect(byIp.body.data[0].longitude).toBe(-98.21);

      const arUser = await createUser({ country: "AR" });
      const byProfile = await request(app)
        .get("/api/events")
        .set("X-Forwarded-For", "8.8.8.8")
        .set(bearer(arUser.token));
      expect(byProfile.status).toBe(200);
      expect(byProfile.body.total).toBe(1);
      expect(byProfile.body.meta).toEqual({
        country: "AR",
        city: "Puebla",
        latitude: 19.0414,
        longitude: -98.2063,
        source: "profile",
      });
      expect(byProfile.body.data[0].title).toBe("Argentina Event");

      const noEventsCountry = await createUser({ country: "JP" });
      const empty = await request(app)
        .get("/api/events")
        .set("X-Forwarded-For", "8.8.8.8")
        .set(bearer(noEventsCountry.token));
      expect(empty.status).toBe(200);
      expect(empty.body.data).toEqual([]);
      expect(empty.body.total).toBe(0);
      expect(empty.body.meta.country).toBe("JP");
      expect(empty.body.meta.source).toBe("profile");

      const worldwide = await request(app).get("/api/events");
      expect(worldwide.status).toBe(200);
      expect(worldwide.body.total).toBe(4);
      expect(worldwide.body.meta).toEqual({
        country: null,
        city: null,
        latitude: null,
        longitude: null,
        source: "none",
      });
      expect(
        worldwide.body.data.map((event: { title: string }) => event.title),
      ).toEqual(["Coordless MX", "Argentina Event", "Far MX", "Near MX"]);

      const keys = (await import("./helpers/fakeRedis")).fakeRedisKeys();
      const listKeys = keys.filter((key) => key.startsWith("events:list:"));
      expect(listKeys.length).toBeGreaterThanOrEqual(3);
      expect(listKeys.some((key) => key.includes("MX"))).toBe(true);
      expect(listKeys.some((key) => key.includes("AR"))).toBe(true);
    });

    it("parses date filters and rejects invalid dates", async () => {
      const owner = await createUser();
      const app = createApp();
      await createTestEvent({
        title: "January Event",
        createdBy: String(owner.user._id),
        country: "MX",
        start_date: new Date("2030-01-01T12:00:00.000Z"),
      });
      await createTestEvent({
        title: "March Event",
        createdBy: String(owner.user._id),
        country: "MX",
        start_date: new Date("2030-03-01T12:00:00.000Z"),
      });

      const invalid = await request(app).get("/api/events?minDate=not-a-date");
      expect(invalid.status).toBe(400);
      expect(invalid.body).toEqual({ message: "Invalid date" });

      const minOnly = await request(app).get(
        "/api/events?minDate=2030-02-01T00:00:00.000Z",
      );
      expect(minOnly.status).toBe(200);
      expect(minOnly.body.total).toBe(1);
      expect(minOnly.body.data[0].title).toBe("March Event");

      const maxOnly = await request(app).get(
        "/api/events?maxDate=2030-02-01T00:00:00.000Z",
      );
      expect(maxOnly.status).toBe(200);
      expect(maxOnly.body.total).toBe(1);
      expect(maxOnly.body.data[0].title).toBe("January Event");
    });

    it("falls back to IP country after the profile country is cleared", async () => {
      const user = await createUser({ country: "MX" });
      const app = createApp();
      await createTestEvent({
        title: "Argentina Only",
        createdBy: String(user.user._id),
        country: "AR",
        latitude: -34.6037,
        longitude: -58.3816,
      });

      const before = await request(app)
        .get("/api/events")
        .set("X-Forwarded-For", "8.8.8.8")
        .set(bearer(user.token));
      expect(before.body.meta.country).toBe("MX");
      expect(before.body.meta.source).toBe("profile");
      expect(before.body.total).toBe(0);

      const cleared = await request(app)
        .put("/api/users")
        .set(bearer(user.token))
        .send({ country: null });
      expect(cleared.status).toBe(200);

      const after = await request(app)
        .get("/api/events")
        .set("X-Forwarded-For", "200.1.2.3")
        .set(bearer(user.token));
      expect(after.status).toBe(200);
      expect(after.body.meta.country).toBe("AR");
      expect(after.body.meta.source).toBe("ip");
      expect(after.body.total).toBe(1);
      expect(after.body.data[0].title).toBe("Argentina Only");
    });

    it("filters recommended events by profile country, preferences and distance", async () => {
      const categoryA = await createCategory("Pref A");
      const categoryB = await createCategory("Pref B");
      const user = await createUser({ country: "MX" });
      await User.updateOne(
        { _id: user.user._id },
        { $set: { preferences: [categoryA._id] } },
      );
      const app = createApp();

      await createTestEvent({
        title: "Recommended Near",
        createdBy: String(user.user._id),
        category: String(categoryA._id),
        country: "MX",
        latitude: 19.05,
        longitude: -98.21,
        start_date: new Date("2030-05-01T12:00:00.000Z"),
      });
      await createTestEvent({
        title: "Recommended Far",
        createdBy: String(user.user._id),
        category: String(categoryA._id),
        country: "MX",
        latitude: 20.6597,
        longitude: -103.3496,
        start_date: new Date("2030-01-01T12:00:00.000Z"),
      });
      await createTestEvent({
        title: "Other Category",
        createdBy: String(user.user._id),
        category: String(categoryB._id),
        country: "MX",
        latitude: 19.0414,
        longitude: -98.2063,
      });
      await createTestEvent({
        title: "Other Country",
        createdBy: String(user.user._id),
        category: String(categoryA._id),
        country: "AR",
        latitude: -34.6037,
        longitude: -58.3816,
      });

      const anonymous = await request(app).get("/api/events/recommended");
      expect(anonymous.status).toBe(401);

      const recommended = await request(app)
        .get("/api/events/recommended")
        .set("X-Forwarded-For", "8.8.8.8")
        .set(bearer(user.token));
      expect(recommended.status).toBe(200);
      expect(recommended.body.total).toBe(2);
      expect(
        recommended.body.data.map((event: { title: string }) => event.title),
      ).toEqual(["Recommended Near", "Recommended Far"]);
      expect(recommended.body.meta).toEqual({
        country: "MX",
        city: "Puebla",
        latitude: 19.0414,
        longitude: -98.2063,
        source: "profile",
      });

      const arUser = await createUser();
      await User.updateOne(
        { _id: arUser.user._id },
        { $set: { preferences: [categoryA._id] } },
      );
      const byIp = await request(app)
        .get("/api/events/recommended")
        .set("X-Forwarded-For", "200.1.2.3")
        .set(bearer(arUser.token));
      expect(byIp.status).toBe(200);
      expect(byIp.body.total).toBe(1);
      expect(byIp.body.data[0].title).toBe("Other Country");
      expect(byIp.body.meta.source).toBe("ip");
      expect(byIp.body.meta.country).toBe("AR");
    });

    it("filters and orders search results by country and distance", async () => {
      const owner = await createUser({ username: "rockorganizer" });
      const app = createApp();

      await createTestEvent({
        title: "Rock Near",
        description: "Rock festival",
        createdBy: String(owner.user._id),
        country: "MX",
        latitude: 19.05,
        longitude: -98.21,
        start_date: new Date("2030-02-01T12:00:00.000Z"),
      });
      await createTestEvent({
        title: "Rock Far",
        description: "Rock festival",
        createdBy: String(owner.user._id),
        country: "MX",
        latitude: 20.6597,
        longitude: -103.3496,
        start_date: new Date("2030-01-01T12:00:00.000Z"),
      });
      await createTestEvent({
        title: "Rock AR",
        description: "Rock festival",
        createdBy: String(owner.user._id),
        country: "AR",
        latitude: -34.6037,
        longitude: -58.3816,
      });
      await createTestEvent({
        title: "Jazz MX",
        description: "Jazz festival",
        createdBy: String(owner.user._id),
        country: "MX",
        latitude: 19.0414,
        longitude: -98.2063,
      });

      const search = await request(app)
        .get("/api/events/search?search=text&searchTerm=Rock")
        .set("X-Forwarded-For", "8.8.8.8");
      expect(search.status).toBe(200);
      expect(search.body.total).toBe(2);
      expect(
        search.body.data.map((event: { title: string }) => event.title),
      ).toEqual(["Rock Near", "Rock Far"]);
      expect(search.body.meta).toEqual({
        country: "MX",
        city: "Puebla",
        latitude: 19.0414,
        longitude: -98.2063,
        source: "ip",
      });

      const invalidToken = await request(app)
        .get("/api/events/search?search=text&searchTerm=Rock")
        .set("X-Forwarded-For", "8.8.8.8")
        .set(bearer("bad"));
      expect(invalidToken.status).toBe(200);
      expect(invalidToken.body.total).toBe(2);

      const byUser = await request(app)
        .get("/api/events/search?search=user&searchTerm=rockorganizer")
        .set("X-Forwarded-For", "8.8.8.8");
      expect(byUser.status).toBe(200);
      expect(byUser.body.total).toBe(3);
      const raw = JSON.stringify(byUser.body);
      expect(raw).not.toContain(owner.user.email);
      expect(raw).not.toContain("password");

      const searchAr = await request(app)
        .get("/api/events/search?search=text&searchTerm=Rock")
        .set("X-Forwarded-For", "200.1.2.3");
      expect(searchAr.body.total).toBe(1);
      expect(searchAr.body.data[0].title).toBe("Rock AR");
    });
  });

  it("invalidates list cache when an event is created", async () => {
    const user = await createUser({ country: "MX" });
    const category = await createCategory();
    const app = createApp();

    await createTestEvent({
      title: "Existing",
      createdBy: String(user.user._id),
      country: "MX",
    });

    const before = await request(app)
      .get("/api/events")
      .set(bearer(user.token));
    expect(before.body.total).toBe(1);

    const created = await createEventViaApi(app, user.token, category.name, {
      country: "MX",
      latitude: 19.1,
      longitude: -98.2,
    });
    expect(created.status).toBe(201);

    const after = await request(app).get("/api/events").set(bearer(user.token));
    expect(after.body.total).toBe(2);
    expect(after.body.data.map((e: { title: string }) => e.title)).toContain(
      created.body.title,
    );
    expect(new Types.ObjectId(created.body._id).toString()).toBe(
      created.body._id,
    );
  });
});
