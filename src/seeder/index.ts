import mongoose from "mongoose";
import dotenv from "dotenv";
import { generateData } from "../services/seeder.service";
import { assertSeedAllowed } from "./guard";
import { printError, printLine } from "../utils/cli";

dotenv.config();

const MONGODB_URI =
  process.env.MONGODB_URI || "mongodb://localhost:27017/eventnetwork";

const dropAndSeed = async () => {
  try {
    assertSeedAllowed();
    await mongoose.connect(MONGODB_URI, { autoIndex: true });

    const db = mongoose.connection.db;
    if (db) {
      const collections = await db.collections();
      for (const collection of collections) {
        await collection.drop();
      }
    }
    printLine("All collections dropped");

    await generateData();
    printLine("All data generated");
  } catch (err) {
    printError(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  } finally {
    await mongoose.connection.close();
  }
};

dropAndSeed();
