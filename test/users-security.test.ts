import request from "supertest";
import bcrypt from "bcrypt";
import { Types } from "mongoose";
import { createApp } from "../src/app";
import { Comment, Event, Rating, User } from "../src/models";
import { clearTestDb, closeTestDb, connectTestDb } from "./helpers/db";
import {
  bearer,
  createTestEvent,
  createUser,
  uniqueSuffix,
} from "./helpers/factories";
import { fakeRedisKeys } from "./helpers/fakeRedis";

async function verifyPassword(
  userId: string,
  password: string,
): Promise<boolean> {
  const stored = await User.findById(userId).select("+password +salt");
  if (!stored) return false;
  return bcrypt.compare(password, stored.password);
}

describe("users security and privacy", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it("returns own sanitized profile on /me and public profile on /:id", async () => {
    const { user, token, password } = await createUser({
      country: "MX",
      language: "es",
      first_name: "Ana",
      last_name: "Perez",
      phone: "5551234567",
    });
    const other = await createUser();
    const app = createApp();

    const me = await request(app).get("/api/users/me").set(bearer(token));
    expect(me.status).toBe(200);
    expect(me.body._id).toBe(String(user._id));
    expect(me.body.email).toBe(user.email);
    expect(me.body.phone).toBe("5551234567");
    expect(me.body.country).toBe("MX");
    expect(me.body.language).toBe("es");
    expect(me.body.new_user).toBe(true);
    expect(Array.isArray(me.body.preferences)).toBe(true);
    expect(me.body.password).toBeUndefined();
    expect(me.body.salt).toBeUndefined();
    expect(me.body.__v).toBeUndefined();

    const publicResponse = await request(app)
      .get(`/api/users/${user._id}`)
      .set(bearer(other.token));
    expect(publicResponse.status).toBe(200);
    expect(Object.keys(publicResponse.body).sort()).toEqual(
      ["_id", "country", "first_name", "last_name", "username"].sort(),
    );
    expect(publicResponse.body.email).toBeUndefined();
    expect(publicResponse.body.phone).toBeUndefined();
    expect(publicResponse.body.birthdate).toBeUndefined();
    expect(publicResponse.body.address).toBeUndefined();
    expect(publicResponse.body.password).toBeUndefined();
    expect(publicResponse.body.salt).toBeUndefined();
    expect(password).toBeTruthy();

    const unknownId = new Types.ObjectId().toString();
    const unknown = await request(app)
      .get(`/api/users/${unknownId}`)
      .set(bearer(other.token));
    expect(unknown.status).toBe(404);
    expect(unknown.body).toEqual({ message: "User not found" });

    const invalidId = await request(app)
      .get("/api/users/not-an-id")
      .set(bearer(other.token));
    expect(invalidId.status).toBe(404);
    expect(invalidId.body).toEqual({ message: "User not found" });
  });

  it("removes the user directory and find-email endpoints", async () => {
    const { token } = await createUser();
    const app = createApp();

    const list = await request(app).get("/api/users").set(bearer(token));
    expect(list.status).toBe(404);

    const findEmailAnonymous = await request(app).get("/api/users/find-email");
    expect(findEmailAnonymous.status).toBe(404);

    const findEmailAuth = await request(app)
      .get("/api/users/find-email")
      .set(bearer(token));
    expect(findEmailAuth.status).toBe(404);
  });

  it("persists only whitelisted fields on PUT /users", async () => {
    const { user, token, password } = await createUser();
    const friend = await createUser();
    const app = createApp();

    const response = await request(app)
      .put("/api/users")
      .set(bearer(token))
      .send({
        first_name: "New",
        last_name: "Name",
        email: `updated_${uniqueSuffix()}@test.com`,
        address: "New address 123",
        country: "ar",
        language: "es",
        password: "Hacked-Pass1!",
        friends: [friend.user._id],
        events: [new Types.ObjectId().toString()],
        createdEvents: [new Types.ObjectId().toString()],
        role: "admin",
        rating: 5,
        new_user: false,
        disabled: true,
      });

    expect(response.status).toBe(200);
    expect(response.body.first_name).toBe("New");
    expect(response.body.country).toBe("AR");
    expect(response.body.language).toBe("es");
    expect(response.body.rating).toBeUndefined();
    expect(response.body.new_user).toBe(true);

    expect(await verifyPassword(user._id, password)).toBe(true);
    const stored = await User.findById(user._id);
    expect(stored?.disabled).toBe(false);
    expect(stored?.friends).toEqual([]);
    expect(stored?.rating).toBeUndefined();
    expect((stored as unknown as Record<string, unknown>).role).toBeUndefined();

    const invalidCountry = await request(app)
      .put("/api/users")
      .set(bearer(token))
      .send({ country: "ZZ" });
    expect(invalidCountry.status).toBe(400);
    expect(invalidCountry.body).toEqual({ message: "Invalid country code" });

    const invalidLanguage = await request(app)
      .put("/api/users")
      .set(bearer(token))
      .send({ language: "fr" });
    expect(invalidLanguage.status).toBe(400);
    expect(invalidLanguage.body).toEqual({ message: "Invalid language" });
  });

  it("validates country and language on signup", async () => {
    const app = createApp();
    const suffix = uniqueSuffix();
    const valid = await request(app)
      .post("/api/auth/signup")
      .send({
        username: `signup_${suffix}`,
        email: `signup_${suffix}@test.com`,
        password: "StrongPass1!",
        country: "ar",
        language: "es",
      });
    expect(valid.status).toBe(200);
    const created = await User.findOne({ username: `signup_${suffix}` });
    expect(created?.country).toBe("AR");
    expect(created?.language).toBe("es");

    const defaultLanguage = await request(app)
      .post("/api/auth/signup")
      .send({
        username: `signup2_${suffix}`,
        email: `signup2_${suffix}@test.com`,
        password: "StrongPass1!",
      });
    expect(defaultLanguage.status).toBe(200);
    const createdDefault = await User.findOne({
      username: `signup2_${suffix}`,
    });
    expect(createdDefault?.language).toBe("en");

    const badCountry = await request(app)
      .post("/api/auth/signup")
      .send({
        username: `signup3_${suffix}`,
        email: `signup3_${suffix}@test.com`,
        password: "StrongPass1!",
        country: "ZZ",
      });
    expect(badCountry.status).toBe(400);
    expect(badCountry.body).toEqual({ message: "Invalid country code" });

    const badLanguage = await request(app)
      .post("/api/auth/signup")
      .send({
        username: `signup4_${suffix}`,
        email: `signup4_${suffix}@test.com`,
        password: "StrongPass1!",
        language: "fr",
      });
    expect(badLanguage.status).toBe(400);
    expect(badLanguage.body).toEqual({ message: "Invalid language" });
  });

  it("matches contacts only for matched users with normalized input", async () => {
    const viewer = await createUser();
    const suffix = uniqueSuffix();
    const matchEmail = `match_${suffix}@test.com`;
    const matchPhone = "5551234567";
    const matched = await createUser({
      email: matchEmail,
      phone: matchPhone,
      first_name: "Match",
    });
    await createUser({ email: `other_${suffix}@test.com` });
    const app = createApp();

    const response = await request(app)
      .post("/api/users/match-contacts")
      .set(bearer(viewer.token))
      .send({
        emails: [`  ${matchEmail.toUpperCase()} `, `nobody_${suffix}@test.com`],
        phones: ["555-123-4567", "0000000000"],
        ignored: "value",
      });

    expect(response.status).toBe(200);
    expect(response.body.total).toBe(1);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0]._id).toBe(String(matched.user._id));
    expect(response.body.data[0].username).toBe(matched.user.username);
    expect(response.body.data[0].email).toBeUndefined();
    expect(response.body.data[0].phone).toBeUndefined();
    const raw = JSON.stringify(response.body);
    expect(raw).not.toContain(matchEmail);
    expect(raw).not.toContain(matchPhone);
    expect(raw).not.toContain(`nobody_${suffix}`);

    const empty = await request(app)
      .post("/api/users/match-contacts")
      .set(bearer(viewer.token))
      .send({});
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ data: [], total: 0 });

    const tooMany = await request(app)
      .post("/api/users/match-contacts")
      .set(bearer(viewer.token))
      .send({
        emails: Array.from(
          { length: 501 },
          (_item, index) => `u${index}@x.com`,
        ),
      });
    expect(tooMany.status).toBe(400);

    const anonymous = await request(app)
      .post("/api/users/match-contacts")
      .send({ emails: [matchEmail] });
    expect(anonymous.status).toBe(401);
  });

  it("matches legacy uppercase emails and formatted phones and excludes self", async () => {
    const suffix = uniqueSuffix();
    const viewer = await createUser({
      email: `viewer_${suffix}@test.com`,
      phone: "5550001111",
    });
    const stored = await createUser();
    const legacyEmail = `Maria.${suffix}@Example.COM`;
    const legacyPhone = "555-123-4567";
    await User.collection.updateOne(
      { _id: new Types.ObjectId(stored.user._id) },
      { $set: { email: legacyEmail, phone: legacyPhone } },
    );
    const app = createApp();

    const response = await request(app)
      .post("/api/users/match-contacts")
      .set(bearer(viewer.token))
      .send({
        emails: [
          ` ${legacyEmail.toLowerCase()} `,
          viewer.user.email.toUpperCase(),
        ],
        phones: ["5551234567", "555-000-1111"],
      });

    expect(response.status).toBe(200);
    expect(response.body.total).toBe(1);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0]._id).toBe(String(stored.user._id));
    expect(JSON.stringify(response.body)).not.toContain(
      String(viewer.user._id),
    );
    expect(JSON.stringify(response.body)).not.toContain(legacyEmail);
    expect(JSON.stringify(response.body)).not.toContain(legacyPhone);
  });

  it("normalizes email and phone on signup and profile updates", async () => {
    const app = createApp();
    const suffix = uniqueSuffix();
    const signupEmail = `Signup.${suffix}@Example.COM`;
    const signup = await request(app)
      .post("/api/auth/signup")
      .send({
        username: `norm_${suffix}`,
        email: signupEmail,
        password: "StrongPass1!",
        phone: "+52 55 1234 5678",
      });
    expect(signup.status).toBe(200);
    const created = await User.findOne({ username: `norm_${suffix}` });
    expect(created?.email).toBe(signupEmail.toLowerCase());
    expect(created?.phone).toBe("525512345678");

    const login = await request(app)
      .post("/api/auth/login")
      .send({
        username: `norm_${suffix}`,
        password: "StrongPass1!",
      });
    expect(login.status).toBe(200);
    const updatedEmail = `Updated.${suffix}@Example.COM`;
    const updated = await request(app)
      .put("/api/users")
      .set(bearer(login.body.token))
      .send({ email: updatedEmail, phone: "(555) 123-4567" });
    expect(updated.status).toBe(200);
    expect(updated.body.email).toBe(updatedEmail.toLowerCase());
    expect(updated.body.phone).toBe("5551234567");

    const stored = await User.findById(created?._id);
    expect(stored?.email).toBe(updatedEmail.toLowerCase());
    expect(stored?.phone).toBe("5551234567");
  });

  it("clears country and language with null or empty on PUT /users", async () => {
    const { user, token } = await createUser({
      country: "MX",
      language: "es",
    });
    const app = createApp();

    const response = await request(app)
      .put("/api/users")
      .set(bearer(token))
      .send({ country: null, language: "" });
    expect(response.status).toBe(200);
    expect(response.body.country).toBeUndefined();
    expect(response.body.language).toBe("en");

    const stored = await User.findById(user._id);
    expect(stored?.language).toBe("en");
    const raw = await User.collection.findOne({
      _id: new Types.ObjectId(user._id),
    });
    expect(raw?.country).toBeUndefined();
    expect(raw?.language).toBeUndefined();

    const geo = await request(app).get("/api/geo").set(bearer(token));
    expect(geo.status).toBe(200);
    expect(geo.body.source).toBe("none");
  });

  it("keeps friend add and remove symmetric and idempotent", async () => {
    const userA = await createUser();
    const userB = await createUser();
    const app = createApp();

    const add = await request(app)
      .post("/api/users/add-friend")
      .set(bearer(userA.token))
      .send({ friendId: String(userB.user._id) });
    expect(add.status).toBe(204);

    const storedA = await User.findById(userA.user._id);
    const storedB = await User.findById(userB.user._id);
    expect(storedA?.friends.map(String)).toContain(String(userB.user._id));
    expect(storedB?.friends.map(String)).toContain(String(userA.user._id));

    const addAgain = await request(app)
      .post("/api/users/add-friend")
      .set(bearer(userA.token))
      .send({ friendId: String(userB.user._id) });
    expect(addAgain.status).toBe(204);
    const afterTwice = await User.findById(userA.user._id);
    expect(afterTwice?.friends).toHaveLength(1);

    const friends = await request(app)
      .get("/api/users/friends")
      .set(bearer(userA.token));
    expect(friends.status).toBe(200);
    expect(friends.body.total).toBe(1);
    expect(friends.body.data[0].username).toBe(userB.user.username);
    expect(friends.body.data[0].email).toBeUndefined();

    const self = await request(app)
      .post("/api/users/add-friend")
      .set(bearer(userA.token))
      .send({ friendId: String(userA.user._id) });
    expect(self.status).toBe(400);

    const selfUppercase = await request(app)
      .post("/api/users/add-friend")
      .set(bearer(userA.token))
      .send({ friendId: String(userA.user._id).toUpperCase() });
    expect(selfUppercase.status).toBe(400);

    const missingFriend = await request(app)
      .post("/api/users/add-friend")
      .set(bearer(userA.token))
      .send({});
    expect(missingFriend.status).toBe(400);

    const malformedFriend = await request(app)
      .post("/api/users/add-friend")
      .set(bearer(userA.token))
      .send({ friendId: "not-an-id" });
    expect(malformedFriend.status).toBe(400);

    const unknown = await request(app)
      .post("/api/users/add-friend")
      .set(bearer(userA.token))
      .send({ friendId: new Types.ObjectId().toString() });
    expect(unknown.status).toBe(404);

    const remove = await request(app)
      .put(`/api/users/remove-friend/${userB.user._id}`)
      .set(bearer(userA.token));
    expect(remove.status).toBe(204);
    const removedA = await User.findById(userA.user._id);
    const removedB = await User.findById(userB.user._id);
    expect(removedA?.friends).toHaveLength(0);
    expect(removedB?.friends).toHaveLength(0);

    const removeAgain = await request(app)
      .put(`/api/users/remove-friend/${userB.user._id}`)
      .set(bearer(userA.token));
    expect(removeAgain.status).toBe(204);

    const removeSelf = await request(app)
      .put(`/api/users/remove-friend/${userA.user._id}`)
      .set(bearer(userA.token));
    expect(removeSelf.status).toBe(400);

    const removeSelfUppercase = await request(app)
      .put(`/api/users/remove-friend/${String(userA.user._id).toUpperCase()}`)
      .set(bearer(userA.token));
    expect(removeSelfUppercase.status).toBe(400);

    const removeUnknown = await request(app)
      .put(`/api/users/remove-friend/${new Types.ObjectId().toString()}`)
      .set(bearer(userA.token));
    expect(removeUnknown.status).toBe(404);
  });

  it("deletes account data and invalidates the token", async () => {
    const userA = await createUser({ country: "MX" });
    const userB = await createUser();
    const userC = await createUser();
    const app = createApp();

    const event1 = await createTestEvent({
      createdBy: String(userA.user._id),
      users: [String(userB.user._id)],
      country: "MX",
    });
    const event2 = await createTestEvent({
      createdBy: String(userB.user._id),
      users: [String(userA.user._id)],
      country: "MX",
    });

    const commentA1 = await Comment.create({
      text: "A on own event",
      user: userA.user._id,
      event: event1._id,
    });
    const commentB1 = await Comment.create({
      text: "B on A event",
      user: userB.user._id,
      event: event1._id,
    });
    const commentA2 = await Comment.create({
      text: "A on B event",
      user: userA.user._id,
      event: event2._id,
    });
    await Event.updateOne(
      { _id: event1._id },
      { $set: { comments: [commentA1._id, commentB1._id] } },
    );
    await Event.updateOne(
      { _id: event2._id },
      { $set: { comments: [commentA2._id] } },
    );

    const ratingA = await Rating.create({
      ratedBy: userA.user._id,
      ratedUser: userB.user._id,
      event: event2._id,
      rating: 5,
    });
    const ratingC = await Rating.create({
      ratedBy: userC.user._id,
      ratedUser: userA.user._id,
      event: event1._id,
      rating: 4,
    });
    await Event.updateOne(
      { _id: event1._id },
      { $set: { ratings: [ratingC._id] } },
    );
    await Event.updateOne(
      { _id: event2._id },
      { $set: { ratings: [ratingA._id] } },
    );

    await User.updateOne(
      { _id: userA.user._id },
      {
        $set: {
          friends: [userB.user._id],
          events: [event2._id],
          createdEvents: [event1._id],
        },
      },
    );
    await User.updateOne(
      { _id: userB.user._id },
      {
        $set: {
          friends: [userA.user._id],
          events: [event1._id],
          createdEvents: [event2._id],
        },
      },
    );

    const listBefore = await request(app)
      .get("/api/events")
      .set(bearer(userA.token));
    expect(listBefore.status).toBe(200);
    expect(fakeRedisKeys().some((key) => key.startsWith("events:list:"))).toBe(
      true,
    );

    const response = await request(app)
      .delete("/api/users/me")
      .set(bearer(userA.token));
    expect(response.status).toBe(204);

    expect(await User.findById(userA.user._id)).toBeNull();
    expect(await Comment.findById(commentA1._id)).toBeNull();
    expect(await Comment.findById(commentB1._id)).toBeNull();
    expect(await Comment.findById(commentA2._id)).toBeNull();
    expect(await Rating.findById(ratingA._id)).toBeNull();
    expect(await Rating.findById(ratingC._id)).toBeNull();
    expect(await Event.findById(event1._id)).toBeNull();

    const remainingEvent = await Event.findById(event2._id);
    expect(remainingEvent).not.toBeNull();
    expect(remainingEvent?.users.map(String)).not.toContain(
      String(userA.user._id),
    );
    expect(remainingEvent?.comments.map(String)).not.toContain(
      String(commentA2._id),
    );
    expect(remainingEvent?.ratings.map(String)).not.toContain(
      String(ratingA._id),
    );

    const remainingB = await User.findById(userB.user._id);
    expect(remainingB?.friends.map(String)).not.toContain(
      String(userA.user._id),
    );
    expect(remainingB?.events.map(String)).not.toContain(String(event1._id));

    expect(fakeRedisKeys().some((key) => key.startsWith("events:list:"))).toBe(
      false,
    );

    const afterDelete = await request(app)
      .get("/api/users/me")
      .set(bearer(userA.token));
    expect(afterDelete.status).toBe(401);
  });

  it("clears detail cache for events where the deleted user only commented", async () => {
    const owner = await createUser();
    const commenter = await createUser();
    const app = createApp();
    const event = await createTestEvent({
      createdBy: String(owner.user._id),
      users: [],
      country: "MX",
    });
    const comment = await Comment.create({
      text: "comment only",
      user: commenter.user._id,
      event: event._id,
    });
    await Event.updateOne(
      { _id: event._id },
      { $addToSet: { comments: comment._id } },
    );

    const before = await request(app).get(`/api/events/${event._id}`);
    expect(before.status).toBe(200);
    expect(before.body.comments).toHaveLength(1);
    expect(before.body.comments[0].user.username).toBe(commenter.user.username);
    const detailKey = `events:detail:${event._id}`;
    expect(fakeRedisKeys()).toContain(detailKey);

    const response = await request(app)
      .delete("/api/users/me")
      .set(bearer(commenter.token));
    expect(response.status).toBe(204);
    expect(fakeRedisKeys()).not.toContain(detailKey);
    expect(await Comment.findById(comment._id)).toBeNull();

    const after = await request(app).get(`/api/events/${event._id}`);
    expect(after.status).toBe(200);
    expect(after.body.comments).toHaveLength(0);
    expect(JSON.stringify(after.body)).not.toContain(commenter.user.username);
  });
});
