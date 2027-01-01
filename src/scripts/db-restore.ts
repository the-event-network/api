import "../config/loadEnv";
import fs from "node:fs";
import zlib from "node:zlib";
import { promisify } from "node:util";
import mongoose from "mongoose";
import { assertEnvironmentTarget } from "../config/envGuard";
import { printError, printLine } from "../utils/cli";
import { BackupFile, parseBackupFile } from "./backupFormat";
import { hasFlag, readOption } from "./cliArgs";
import { DEFAULT_MONGODB_URI, withMongoConnection } from "./mongoConnection";

const gunzip = promisify(zlib.gunzip);

export interface RestoreOptions {
  file: string;
  uri?: string;
  drop?: boolean;
}

export interface RestoreResult {
  file: string;
  database: string;
  collections: number;
  documents: number;
}

async function readBackup(file: string): Promise<BackupFile> {
  const compressed = await fs.promises.readFile(file);
  const raw = await gunzip(compressed);
  return parseBackupFile(raw.toString("utf8"));
}

export async function restoreDatabase(
  options: RestoreOptions,
): Promise<RestoreResult> {
  const uri = options.uri ?? process.env.MONGODB_URI ?? DEFAULT_MONGODB_URI;
  const env: NodeJS.ProcessEnv = { ...process.env, MONGODB_URI: uri };
  assertEnvironmentTarget(env);
  if (env.NODE_ENV === "production" && env.ALLOW_RESTORE !== "1") {
    throw new Error(
      "Refusing to restore in production without ALLOW_RESTORE=1 (set the variable to exactly 1)",
    );
  }
  const drop = options.drop ?? false;
  const backup = await readBackup(options.file);

  return withMongoConnection(uri, async () => {
    const db = mongoose.connection.db;
    if (!db) throw new Error("MongoDB connection is not available");

    const entries = Object.entries(backup.collections).sort(([a], [b]) =>
      a.localeCompare(b),
    );

    if (!drop) {
      for (const [name] of entries) {
        const existing = await db.collection(name).countDocuments({});
        if (existing > 0) {
          throw new Error(
            `Refusing to restore into non-empty collection "${name}" without --drop`,
          );
        }
      }
    }

    let totalDocuments = 0;
    for (const [name, collection] of entries) {
      if (drop) {
        await db.collection(name).deleteMany({});
      }
      if (collection.documents.length > 0) {
        await db.collection(name).insertMany(collection.documents);
      }
      totalDocuments += collection.documents.length;
    }

    printLine(
      `restore file=${options.file} database=${db.databaseName} collections=${entries.length} documents=${totalDocuments}`,
    );
    return {
      file: options.file,
      database: db.databaseName,
      collections: entries.length,
      documents: totalDocuments,
    };
  });
}

async function main(): Promise<void> {
  try {
    const file = readOption("--file");
    if (!file) throw new Error("Missing --file <path>");
    await restoreDatabase({
      file,
      uri: readOption("--uri"),
      drop: hasFlag("--drop"),
    });
  } catch (err) {
    printError(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}

if (require.main === module) {
  void main();
}
