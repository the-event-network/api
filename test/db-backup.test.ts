import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { Types } from "mongoose";
import { backupDatabase } from "../src/scripts/db-backup";
import { restoreDatabase } from "../src/scripts/db-restore";
import { Category, Event, User } from "../src/models";
import { clearTestDb, closeTestDb, connectTestDb } from "./helpers/db";
import {
  createCategory,
  createTestEvent,
  createUser,
} from "./helpers/factories";

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "api-backup-test-"));
}

function readBackupJson(file: string): unknown {
  const raw = zlib.gunzipSync(fs.readFileSync(file));
  return JSON.parse(raw.toString("utf8")) as unknown;
}

describe("db:backup and db:restore", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it("writes a timestamped gzipped backup with counts and no secrets", async () => {
    const owner = await createUser({ email: "secret-owner@real-domain.com" });
    const category = await createCategory("Technology");
    const start = new Date("2030-03-01T10:00:00.000Z");
    const event = await createTestEvent({
      createdBy: String(owner.user._id),
      category: String(category._id),
      start_date: start,
      end_date: new Date("2030-03-01T12:00:00.000Z"),
      title: "Backup Event",
    });
    const outDir = makeTempDir();
    const now = new Date("2027-01-02T03:04:05.000Z");
    const lines: string[] = [];
    const writeSpy = jest
      .spyOn(process.stdout, "write")
      .mockImplementation((chunk: string | Uint8Array) => {
        lines.push(String(chunk));
        return true;
      });

    let result;
    try {
      result = await backupDatabase({ outDir, now });
    } finally {
      writeSpy.mockRestore();
    }

    expect(result.database).toBeTruthy();
    expect(result.file).toBe(
      path.join(outDir, `${result.database}-20270102T030405Z.json.gz`),
    );
    expect(fs.existsSync(result.file)).toBe(true);
    expect(result.collections).toBeGreaterThanOrEqual(3);
    expect(result.documents).toBeGreaterThanOrEqual(3);

    const output = lines.join("");
    expect(output).toContain("collection=users documents=1");
    expect(output).toContain("collection=events documents=1");
    expect(output).toContain("collection=categories documents=1");
    expect(output).toContain(
      `backup file=${result.file} database=${result.database} collections=${result.collections} documents=${result.documents}`,
    );
    expect(output).not.toContain("secret-owner@real-domain.com");
    expect(output).not.toContain("Password1!");
    expect(output).not.toContain("mongodb://");
    expect(output).not.toContain(String(event._id));

    const parsed = readBackupJson(result.file) as {
      database: string;
      createdAt: string;
      collections: Record<
        string,
        { count: number; documents: Record<string, unknown>[] }
      >;
    };
    expect(parsed.database).toBe(result.database);
    expect(parsed.createdAt).toBe("2027-01-02T03:04:05.000Z");
    expect(parsed.collections.users.count).toBe(1);
    expect(parsed.collections.events.count).toBe(1);
    expect(parsed.collections.events.documents[0]._id).toEqual({
      $oid: String(event._id),
    });
    expect(parsed.collections.events.documents[0].start_date).toEqual({
      $date: "2030-03-01T10:00:00Z",
    });
    expect(parsed.collections.users.documents[0]._id).toEqual({
      $oid: String(owner.user._id),
    });
  });

  it("round-trips backup to restore into an empty database", async () => {
    const owner = await createUser({ country: "MX" });
    const category = await createCategory("Music");
    const start = new Date("2030-05-05T08:30:00.000Z");
    const event = await createTestEvent({
      createdBy: String(owner.user._id),
      category: String(category._id),
      start_date: start,
      end_date: new Date("2030-05-05T10:30:00.000Z"),
      title: "Roundtrip Event",
    });
    const outDir = makeTempDir();

    const backup = await backupDatabase({ outDir });
    const originalUsers = await User.collection.find({}).toArray();
    const originalEvents = await Event.collection.find({}).toArray();
    const originalCategories = await Category.collection.find({}).toArray();

    await clearTestDb();

    const restored = await restoreDatabase({ file: backup.file });
    expect(restored.collections).toBe(backup.collections);
    expect(restored.documents).toBe(backup.documents);

    const users = await User.collection.find({}).toArray();
    const events = await Event.collection.find({}).toArray();
    const categories = await Category.collection.find({}).toArray();

    expect(users).toHaveLength(originalUsers.length);
    expect(events).toHaveLength(originalEvents.length);
    expect(categories).toHaveLength(originalCategories.length);

    const restoredEvent = await Event.findById(event._id);
    expect(restoredEvent).not.toBeNull();
    expect(restoredEvent?.title).toBe("Roundtrip Event");
    expect(restoredEvent?.start_date).toBeInstanceOf(Date);
    expect((restoredEvent?.start_date as Date).toISOString()).toBe(
      start.toISOString(),
    );
    const storedRaw = await Event.collection.findOne({
      _id: new Types.ObjectId(event._id),
    });
    expect(storedRaw?._id).toBeInstanceOf(Types.ObjectId);
    expect(String(storedRaw?._id)).toBe(String(event._id));

    const restoredUser = await User.findById(owner.user._id);
    expect(restoredUser?.email).toBe(owner.user.email);
    const restoredCategory = await Category.findById(category._id);
    expect(restoredCategory?.name).toBe("Music");
  });

  it("refuses non-empty targets without --drop and allows overwrite with --drop", async () => {
    const owner = await createUser();
    const originalCategory = await createCategory("Original");
    const outDir = makeTempDir();
    const backup = await backupDatabase({ outDir });

    await expect(
      restoreDatabase({ file: backup.file, drop: false }),
    ).rejects.toThrow("--drop");

    const extra = await createCategory("Added After Backup");
    expect(await Category.countDocuments()).toBe(2);

    const overwritten = await restoreDatabase({
      file: backup.file,
      drop: true,
    });
    expect(overwritten.collections).toBe(backup.collections);
    expect(await Category.countDocuments()).toBe(1);
    expect(await Category.findById(extra._id)).toBeNull();
    expect(await Category.findById(originalCategory._id)).not.toBeNull();
    expect(await User.findById(owner.user._id)).not.toBeNull();
  });

  it("refuses production restore without ALLOW_RESTORE=1 before connecting", async () => {
    const previousEnv = process.env.NODE_ENV;
    const previousAllow = process.env.ALLOW_RESTORE;
    process.env.NODE_ENV = "production";
    delete process.env.ALLOW_RESTORE;
    try {
      await expect(
        restoreDatabase({
          file: path.join(os.tmpdir(), "does-not-matter.json.gz"),
          uri: "mongodb://127.0.0.1:1/eventnetwork",
        }),
      ).rejects.toThrow("ALLOW_RESTORE=1");
    } finally {
      process.env.NODE_ENV = previousEnv;
      if (previousAllow !== undefined)
        process.env.ALLOW_RESTORE = previousAllow;
    }
  });

  it("refuses staging backup against a non-staging database before connecting", async () => {
    const previousEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "staging";
    try {
      await expect(
        backupDatabase({
          outDir: makeTempDir(),
          uri: "mongodb://127.0.0.1:1/eventnetwork",
        }),
      ).rejects.toThrow("_staging");
    } finally {
      process.env.NODE_ENV = previousEnv;
    }
  });
});
