import "../config/loadEnv";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { promisify } from "node:util";
import mongoose from "mongoose";
import { assertEnvironmentTarget } from "../config/envGuard";
import { printError, printLine } from "../utils/cli";
import {
  BackupCollection,
  BackupFile,
  backupTimestamp,
  serializeBackupFile,
} from "./backupFormat";
import { readOption } from "./cliArgs";
import { DEFAULT_MONGODB_URI, withMongoConnection } from "./mongoConnection";

const gzip = promisify(zlib.gzip);

export interface BackupOptions {
  outDir?: string;
  uri?: string;
  now?: Date;
}

export interface BackupResult {
  file: string;
  database: string;
  collections: number;
  documents: number;
}

function resolveBackupPath(outDir: string, baseName: string): string {
  let attempt = 0;
  while (true) {
    const suffix = attempt === 0 ? "" : `-${attempt}`;
    const file = path.join(outDir, `${baseName}${suffix}.json.gz`);
    if (!fs.existsSync(file)) return file;
    attempt += 1;
  }
}

export async function backupDatabase(
  options: BackupOptions = {},
): Promise<BackupResult> {
  const outDir = options.outDir ?? "backups";
  const uri = options.uri ?? process.env.MONGODB_URI ?? DEFAULT_MONGODB_URI;
  assertEnvironmentTarget({ ...process.env, MONGODB_URI: uri });
  const now = options.now ?? new Date();

  return withMongoConnection(uri, async () => {
    const db = mongoose.connection.db;
    if (!db) throw new Error("MongoDB connection is not available");

    const infos = await db.listCollections({}, { nameOnly: true }).toArray();
    const collectionNames = infos
      .map((info) => info.name)
      .sort((a, b) => a.localeCompare(b));

    const collections: Record<string, BackupCollection> = {};
    let totalDocuments = 0;

    for (const name of collectionNames) {
      const documents = (await db
        .collection(name)
        .find({})
        .toArray()) as unknown as Record<string, unknown>[];
      collections[name] = { count: documents.length, documents };
      totalDocuments += documents.length;
      printLine(`collection=${name} documents=${documents.length}`);
    }

    const backup: BackupFile = {
      database: db.databaseName,
      createdAt: now.toISOString(),
      collections,
    };
    await fs.promises.mkdir(outDir, { recursive: true });
    const file = resolveBackupPath(
      outDir,
      `${db.databaseName}-${backupTimestamp(now)}`,
    );
    const compressed = await gzip(
      Buffer.from(serializeBackupFile(backup), "utf8"),
    );
    await fs.promises.writeFile(file, compressed);

    const collectionCount = collectionNames.length;
    printLine(
      `backup file=${file} database=${db.databaseName} collections=${collectionCount} documents=${totalDocuments}`,
    );
    return {
      file,
      database: db.databaseName,
      collections: collectionCount,
      documents: totalDocuments,
    };
  });
}

async function main(): Promise<void> {
  try {
    await backupDatabase({
      outDir: readOption("--out-dir"),
      uri: readOption("--uri"),
    });
  } catch (err) {
    printError(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}

if (require.main === module) {
  void main();
}
