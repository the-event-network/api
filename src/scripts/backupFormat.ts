import mongoose from "mongoose";

export interface BackupCollection {
  count: number;
  documents: Record<string, unknown>[];
}

export interface BackupFile {
  database: string;
  createdAt: string;
  collections: Record<string, BackupCollection>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseCollection(value: unknown): BackupCollection {
  if (!isRecord(value)) throw new Error("Invalid backup collection entry");
  const documents = value.documents;
  if (!Array.isArray(documents)) {
    throw new Error("Invalid backup collection documents");
  }
  const parsedDocuments: Record<string, unknown>[] = [];
  for (const document of documents) {
    if (!isRecord(document)) throw new Error("Invalid backup document");
    parsedDocuments.push(document);
  }
  if (
    typeof value.count !== "number" ||
    value.count !== parsedDocuments.length
  ) {
    throw new Error("Backup collection count does not match documents");
  }
  return { count: value.count, documents: parsedDocuments };
}

export function parseBackupFile(raw: string): BackupFile {
  const parsed: unknown = mongoose.mongo.BSON.EJSON.parse(raw) as unknown;
  if (!isRecord(parsed)) throw new Error("Invalid backup file");
  if (typeof parsed.database !== "string" || parsed.database === "") {
    throw new Error("Invalid backup database name");
  }
  if (typeof parsed.createdAt !== "string") {
    throw new Error("Invalid backup createdAt");
  }
  if (!isRecord(parsed.collections)) {
    throw new Error("Invalid backup collections");
  }
  const collections: Record<string, BackupCollection> = {};
  for (const [name, entry] of Object.entries(parsed.collections)) {
    collections[name] = parseCollection(entry);
  }
  return {
    database: parsed.database,
    createdAt: parsed.createdAt,
    collections,
  };
}

export function serializeBackupFile(backup: BackupFile): string {
  return mongoose.mongo.BSON.EJSON.stringify(backup, { relaxed: true });
}

export function backupTimestamp(date: Date): string {
  const iso = date.toISOString();
  return `${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}T${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`;
}
