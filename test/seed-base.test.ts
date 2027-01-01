import categories from "../src/seeder/categories.json";
import seedData from "../src/seeder/data.json";
import { seedBase } from "../src/scripts/seed-base";
import { Category, Event, User } from "../src/models";
import { clearTestDb, closeTestDb, connectTestDb } from "./helpers/db";
import {
  createCategory,
  createTestEvent,
  createUser,
} from "./helpers/factories";

describe("seed:base", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it("seeds the curated categories into an empty database idempotently", async () => {
    expect(categories.length).toBe(35);
    expect(categories).toEqual(seedData.categories);

    const first = await seedBase();
    expect(first).toEqual({ created: 35, existing: 0, total: 35 });
    expect(await Category.countDocuments()).toBe(35);
    expect(await User.countDocuments()).toBe(0);
    expect(await Event.countDocuments()).toBe(0);

    const second = await seedBase();
    expect(second).toEqual({ created: 0, existing: 35, total: 35 });
    expect(await Category.countDocuments()).toBe(35);

    const stored = await Category.find({}).select("name");
    expect(stored.map((category) => category.name).sort()).toEqual(
      [...categories].sort(),
    );
  });

  it("keeps existing collections and unrelated categories without dropping", async () => {
    const owner = await createUser();
    const custom = await createCategory("Custom Category");
    const event = await createTestEvent({
      createdBy: String(owner.user._id),
      country: "MX",
    });

    const result = await seedBase();
    expect(result.created).toBe(35);
    expect(await Category.countDocuments()).toBe(36);
    expect(await Category.findById(custom._id)).not.toBeNull();
    expect(await User.countDocuments()).toBe(1);
    expect(await Event.countDocuments()).toBe(1);
    expect(await Event.findById(event._id)).not.toBeNull();
  });
});
