import request from "supertest";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app";
import { User } from "../src/models";
import { clearTestDb, closeTestDb, connectTestDb } from "./helpers/db";
import { bearer, createUser } from "./helpers/factories";

describe("auth and security", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it("issues a minimal token and a sanitized login user", async () => {
    const { user, password } = await createUser({
      country: "MX",
      language: "es",
      first_name: "Ana",
      last_name: "Perez",
    });
    const app = createApp();

    const response = await request(app)
      .post("/api/auth/login")
      .send({ username: user.username, password });

    expect(response.status).toBe(200);
    expect(typeof response.body.token).toBe("string");
    expect(response.body.user._id).toBe(String(user._id));
    expect(response.body.user.email).toBe(user.email);
    expect(response.body.user.country).toBe("MX");
    expect(response.body.user.language).toBe("es");
    expect(response.body.user.password).toBeUndefined();
    expect(response.body.user.salt).toBeUndefined();
    expect(response.body.user.__v).toBeUndefined();

    const decoded = jwt.decode(response.body.token) as unknown as Record<
      string,
      unknown
    >;
    const identityKeys = Object.keys(decoded)
      .filter((key) => key !== "iat" && key !== "exp")
      .sort();
    expect(identityKeys).toEqual(["country", "sub", "username"]);
    expect(decoded.sub).toBe(String(user._id));
    expect(decoded.username).toBe(user.username);
    expect(decoded.country).toBe("MX");
    expect(decoded.password).toBeUndefined();
    expect(decoded.salt).toBeUndefined();
    expect(decoded.email).toBeUndefined();
    expect(decoded.birthdate).toBeUndefined();
    expect(decoded.address).toBeUndefined();
    expect(decoded.friends).toBeUndefined();
    expect(decoded.events).toBeUndefined();
  });

  it("rejects bad credentials and disabled accounts with 401", async () => {
    const { user, password } = await createUser();
    const disabled = await createUser({ disabled: true });
    const app = createApp();

    const wrong = await request(app)
      .post("/api/auth/login")
      .send({ username: user.username, password: "Wrong-Pass1!" });
    expect(wrong.status).toBe(401);
    expect(wrong.body).toEqual({ message: "Invalid username or password" });

    const missing = await request(app)
      .post("/api/auth/login")
      .send({ username: "nobody", password });
    expect(missing.status).toBe(401);
    expect(missing.body).toEqual({ message: "Invalid username or password" });

    const blocked = await request(app)
      .post("/api/auth/login")
      .send({ username: disabled.user.username, password: disabled.password });
    expect(blocked.status).toBe(401);
    expect(blocked.body).toEqual({ message: "Invalid username or password" });
  });

  it("returns 401 for missing, invalid, expired, deleted and disabled user tokens", async () => {
    const { user: deleted } = await createUser();
    const { user: disabled, token: disabledToken } = await createUser();
    await User.updateOne({ _id: disabled._id }, { $set: { disabled: true } });
    await User.deleteOne({ _id: deleted._id });
    const app = createApp();

    const missing = await request(app).get("/api/users/me");
    expect(missing.status).toBe(401);
    expect(missing.body).toEqual({ message: "Unauthorized" });

    const invalid = await request(app)
      .get("/api/users/me")
      .set(bearer("not-a-jwt"));
    expect(invalid.status).toBe(401);
    expect(invalid.body).toEqual({ message: "Unauthorized" });

    const expiredToken = jwt.sign(
      { sub: String(disabled._id), username: disabled.username },
      "test-secret",
      { expiresIn: -10 },
    );
    const expired = await request(app)
      .get("/api/users/me")
      .set(bearer(expiredToken));
    expect(expired.status).toBe(401);

    const deletedToken = jwt.sign(
      { sub: String(deleted._id), username: deleted.username },
      "test-secret",
      { expiresIn: "1h" },
    );
    const deletedResponse = await request(app)
      .get("/api/users/me")
      .set(bearer(deletedToken));
    expect(deletedResponse.status).toBe(401);

    const disabledResponse = await request(app)
      .get("/api/users/me")
      .set(bearer(disabledToken));
    expect(disabledResponse.status).toBe(401);
  });

  it("treats bad tokens as anonymous on optionalAuth routes", async () => {
    const { user, token } = await createUser({ country: "AR" });
    const app = createApp();

    const geoAnonymous = await request(app)
      .get("/api/geo")
      .set(bearer("bad-token"));
    expect(geoAnonymous.status).toBe(200);
    expect(geoAnonymous.body.source).toBe("none");

    const geoProfile = await request(app).get("/api/geo").set(bearer(token));
    expect(geoProfile.status).toBe(200);
    expect(geoProfile.body.country).toBe("AR");
    expect(geoProfile.body.source).toBe("profile");
    expect(geoProfile.body._id).toBeUndefined();
    expect(JSON.stringify(geoProfile.body)).not.toContain(String(user._id));

    const events = await request(app)
      .get("/api/events")
      .set(bearer("bad-token"));
    expect(events.status).toBe(200);
    expect(Array.isArray(events.body.data)).toBe(true);
    expect(events.body.meta.source).toBe("none");

    const search = await request(app)
      .get("/api/events/search?search=text&searchTerm=x")
      .set(bearer("bad-token"));
    expect(search.status).toBe(200);
    expect(Array.isArray(search.body.data)).toBe(true);

    const disabled = await createUser({ disabled: true });
    const disabledGeo = await request(app)
      .get("/api/geo")
      .set(bearer(disabled.token));
    expect(disabledGeo.status).toBe(200);
    expect(disabledGeo.body.source).toBe("none");
    expect(disabledGeo.body.country).toBeNull();
  });

  it("does not count successful logins against the login limiter", async () => {
    const { user, password } = await createUser();
    const app = createApp();
    for (let i = 0; i < 11; i += 1) {
      const response = await request(app)
        .post("/api/auth/login")
        .set("X-Forwarded-For", "5.5.5.5")
        .send({ username: user.username, password });
      expect(response.status).toBe(200);
      expect(typeof response.body.token).toBe("string");
    }
  });

  it("rate limits login per IP and username", async () => {
    const app = createApp();
    const ip = "8.8.8.8";

    for (let i = 0; i < 10; i += 1) {
      const attempt = await request(app)
        .post("/api/auth/login")
        .set("X-Forwarded-For", ip)
        .send({ username: "Ghost", password: "Wrong-Pass1!" });
      expect(attempt.status).toBe(401);
    }

    const blocked = await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", ip)
      .send({ username: " ghost ", password: "Wrong-Pass1!" });
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      message: "Too many login attempts, please try again later",
    });

    const otherUser = await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", ip)
      .send({ username: "other-user", password: "Wrong-Pass1!" });
    expect(otherUser.status).toBe(401);

    const otherIp = await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "9.9.9.9")
      .send({ username: "ghost", password: "Wrong-Pass1!" });
    expect(otherIp.status).toBe(401);
  });

  it("rate limits signup and the global API per IP", async () => {
    const app = createApp();
    const signupIp = "7.7.7.7";

    for (let i = 0; i < 10; i += 1) {
      const attempt = await request(app)
        .post("/api/auth/signup")
        .set("X-Forwarded-For", signupIp)
        .send({});
      expect(attempt.status).toBe(400);
    }
    const blockedSignup = await request(app)
      .post("/api/auth/signup")
      .set("X-Forwarded-For", signupIp)
      .send({});
    expect(blockedSignup.status).toBe(429);
    expect(blockedSignup.body).toEqual({
      message: "Too many signup attempts, please try again later",
    });

    const apiApp = createApp();
    const apiIp = "6.6.6.6";
    for (let i = 0; i < 300; i += 1) {
      const ok = await request(apiApp)
        .get("/api/geo")
        .set("X-Forwarded-For", apiIp);
      expect(ok.status).toBe(200);
    }
    const blockedApi = await request(apiApp)
      .get("/api/geo")
      .set("X-Forwarded-For", apiIp);
    expect(blockedApi.status).toBe(429);
    expect(blockedApi.body).toEqual({
      message: "Too many requests, please try again later",
    });
  });

  it("returns safe 400 errors for malformed JSON and validation failures", async () => {
    const app = createApp();

    const malformed = await request(app)
      .post("/api/auth/login")
      .set("Content-Type", "application/json")
      .send('{"username": "x"');
    expect(malformed.status).toBe(400);
    expect(malformed.body).toEqual({ message: "Invalid JSON" });

    const weak = await request(app)
      .post("/api/auth/signup")
      .send({
        username: `weak_${Date.now()}`,
        email: `weak_${Date.now()}@test.com`,
        password: "weak",
      });
    expect(weak.status).toBe(400);
    expect(typeof weak.body.message).toBe("string");
    expect(weak.body.stack).toBeUndefined();
    expect(Object.keys(weak.body)).toEqual(["message"]);
  });

  it("configures trust proxy", () => {
    const app = createApp();
    expect(app.get("trust proxy")).toBe(1);
  });
});
