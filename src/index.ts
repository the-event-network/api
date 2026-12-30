import dotenv from "dotenv";
import mongoose from "mongoose";
import { createApp } from "./app";
import redisClient from "./cache/client";
import { printError, printLine } from "./utils/cli";

dotenv.config();

const app = createApp();

const PORT = process.env.PORT || "";
const MONGODB_URI = process.env.MONGODB_URI || "";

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

export default app;
