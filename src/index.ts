import "./config/loadEnv";
import mongoose from "mongoose";
import { createApp } from "./app";
import redisClient from "./cache/client";
import { assertEnvironmentTarget } from "./config/envGuard";
import { printError, printLine } from "./utils/cli";

const app = createApp();

const PORT = process.env.PORT || "";
const MONGODB_URI = process.env.MONGODB_URI || "";

function start(): void {
  try {
    assertEnvironmentTarget();
  } catch (err) {
    printError(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
    return;
  }

  mongoose
    .connect(MONGODB_URI, {
      autoIndex: true,
    })
    .then(async () => {
      printLine("Connected to MongoDB");
      try {
        await redisClient.connect();
      } catch (err) {
        printError("Redis unavailable, cache disabled");
      }
      app.listen(PORT, () => printLine(`Server listening on port ${PORT}`));
    })
    .catch((err: unknown) => {
      printError(`MongoDB connection error: ${String(err)}`);
      process.exitCode = 1;
    });
}

start();

export default app;
