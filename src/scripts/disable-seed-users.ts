import crypto from "node:crypto";
import bcrypt from "bcrypt";
import dotenv from "dotenv";
import seedData from "../seeder/data.json";
import { User } from "../models";
import { printError, printLine } from "../utils/cli";
import { DEFAULT_MONGODB_URI, withMongoConnection } from "./mongoConnection";

dotenv.config();

export interface DisableSeedOptions {
  dryRun?: boolean;
  uri?: string;
}

export interface DisableSeedResult {
  matched: number;
  updated: number;
  dryRun: boolean;
}

interface SeedUserRecord {
  username: string;
  email: string;
}

function seedUsernames(): string[] {
  return (seedData.users as SeedUserRecord[]).map((user) => user.username);
}

function seedEmails(): string[] {
  return (seedData.users as SeedUserRecord[]).map((user) => user.email);
}

export async function disableSeedUsers(
  options: DisableSeedOptions = {},
): Promise<DisableSeedResult> {
  const dryRun = options.dryRun ?? false;
  const uri = options.uri ?? process.env.MONGODB_URI ?? DEFAULT_MONGODB_URI;

  return withMongoConnection(uri, async () => {
    const candidates = await User.find({
      $or: [
        { username: { $in: seedUsernames() } },
        { email: { $in: seedEmails() } },
        { email: { $regex: "@example\\.com$", $options: "i" } },
      ],
    }).select("_id username email disabled");

    const pending = candidates.filter((user) => !user.disabled);

    if (!dryRun) {
      for (const user of pending) {
        const randomToken = crypto.randomBytes(32).toString("hex");
        const password = await bcrypt.hash(randomToken, 8);
        const salt = crypto.randomBytes(16).toString("hex");
        await User.updateOne(
          { _id: user._id },
          { $set: { disabled: true, password, salt } },
        );
      }
    }

    return {
      matched: candidates.length,
      updated: pending.length,
      dryRun,
    };
  });
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  try {
    const result = await disableSeedUsers({ dryRun });
    printLine(
      `matched=${result.matched} updated=${result.updated} dryRun=${result.dryRun}`,
    );
  } catch (err) {
    printError(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}

if (require.main === module) {
  void main();
}
