import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import mongoose, { Types } from "mongoose";
import { backupDatabase, BackupResult } from "../src/scripts/db-backup";
import { restoreDatabase } from "../src/scripts/db-restore";
import { serializeBackupFile } from "../src/scripts/backupFormat";
import { Category, Event, User } from "../src/models";
import { clearTestDb, closeTestDb, connectTestDb } from "./helpers/db";
import {
  createCategory,
  createTestEvent,
  createUser,
} from "./helpers/factories";
import { captureStdout } from "./helpers/stdout";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "api-backup-test-"));
  tempDirs.push(dir);
  return dir;
}

function readBackupJson(file: string): unknown {
  const raw = zlib.gunzipSync(fs.readFileSync(file));
  return JSON.parse(raw.toString("utf8")) as unknown;
}

function normalizedCollection(docs: unknown[]): string {
  const sorted = [...docs].sort((a, b) => {
    const idA = String((a as { _id?: unknown })._id ?? "");
    const idB = String((b as { _id?: unknown })._id ?? "");
    return idA.localeCompare(idB);
  });
  return mongoose.mongo.BSON.EJSON.stringify(sorted, { relaxed: true });
}

describe("db:backup and db:restore", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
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
    const captured = captureStdout();

    let result: BackupResult;
    try {
      result = await backupDatabase({ outDir, now });
    } finally {
      captured.restore();
    }

    expect(result.database).toBeTruthy();
    expect(result.file).toBe(
      path.join(outDir, `${result.database}-20270102T030405Z.json.gz`),
    );
    expect(fs.existsSync(result.file)).toBe(true);
    expect(result.collections).toBeGreaterThanOrEqual(3);
    expect(result.documents).toBeGreaterThanOrEqual(3);

    const output = captured.text();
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

  it("does not overwrite a backup taken in the same UTC second", async () => {
    const outDir = makeTempDir();
    const now = new Date("2027-01-03T00:00:00.000Z");
    const first = await backupDatabase({ outDir, now });
    const second = await backupDatabase({ outDir, now });

    expect(second.file).not.toBe(first.file);
    expect(second.file).toMatch(/-1\.json\.gz$/);
    expect(fs.existsSync(first.file)).toBe(true);
    expect(fs.existsSync(second.file)).toBe(true);
  });

  it("round-trips backup to restore into an empty database", async () => {
    const owner = await createUser({ country: "MX" });
    const attendee = await createUser({ country: "MX" });
    const category = await createCategory("Music");
    const start = new Date("2030-05-05T08:30:00.000Z");
    const event = await createTestEvent({
      createdBy: String(owner.user._id),
      category: String(category._id),
      start_date: start,
      end_date: new Date("2030-05-05T10:30:00.000Z"),
      title: "Roundtrip Event",
      users: [String(attendee.user._id)],
    });
    const commentId = new Types.ObjectId();
    const ratingId = new Types.ObjectId();
    await Event.updateOne(
      { _id: new Types.ObjectId(String(event._id)) },
      {
        $set: {
          comments: [commentId],
          ratings: [ratingId],
          users: [
            new Types.ObjectId(String(owner.user._id)),
            new Types.ObjectId(String(attendee.user._id)),
          ],
        },
      },
    );
    await User.updateOne(
      { _id: new Types.ObjectId(String(owner.user._id)) },
      {
        $set: {
          friends: [new Types.ObjectId(String(attendee.user._id))],
          events: [new Types.ObjectId(String(event._id))],
        },
      },
    );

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

    expect(normalizedCollection(users)).toBe(
      normalizedCollection(originalUsers),
    );
    expect(normalizedCollection(events)).toBe(
      normalizedCollection(originalEvents),
    );
    expect(normalizedCollection(categories)).toBe(
      normalizedCollection(originalCategories),
    );

    const restoredEvent = await Event.findById(event._id);
    expect(restoredEvent).not.toBeNull();
    expect(restoredEvent?.title).toBe("Roundtrip Event");
    expect(restoredEvent?.start_date).toBeInstanceOf(Date);
    expect((restoredEvent?.start_date as Date).toISOString()).toBe(
      start.toISOString(),
    );
    expect(restoredEvent?.comments.map(String)).toEqual([String(commentId)]);
    expect(restoredEvent?.ratings.map(String)).toEqual([String(ratingId)]);
    expect(restoredEvent?.users.map(String).sort()).toEqual(
      [String(owner.user._id), String(attendee.user._id)].sort(),
    );

    const storedRaw = await Event.collection.findOne({
      _id: new Types.ObjectId(String(event._id)),
    });
    expect(storedRaw?._id).toBeInstanceOf(Types.ObjectId);
    expect(String(storedRaw?._id)).toBe(String(event._id));

    const restoredUser = await User.findById(owner.user._id);
    expect(restoredUser?.email).toBe(owner.user.email);
    expect(restoredUser?.friends.map(String)).toEqual([
      String(attendee.user._id),
    ]);
    expect(restoredUser?.events.map(String)).toEqual([String(event._id)]);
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

  it("rejects a backup whose collection count does not match its documents", async () => {
    const outDir = makeTempDir();
    const file = path.join(outDir, "corrupt.json.gz");
    const payload = serializeBackupFile({
      database: "test",
      createdAt: new Date("2027-01-04T00:00:00.000Z").toISOString(),
      collections: { users: { count: 2, documents: [{ _id: 1 }] } },
    });
    fs.writeFileSync(file, zlib.gzipSync(Buffer.from(payload, "utf8")));

    await expect(
      restoreDatabase({ file, uri: "mongodb://127.0.0.1:1/eventnetwork" }),
    ).rejects.toThrow("does not match");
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
