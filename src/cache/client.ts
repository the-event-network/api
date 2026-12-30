import Redis from "ioredis";
import { printError, printLine } from "../utils/cli";

const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";

const client = new Redis(REDIS_URL, {
  lazyConnect: true,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 3,
  retryStrategy: () => null,
});

let errorLogged = false;

client.on("connect", () => printLine("Connected to Redis"));
client.on("error", (err: Error) => {
  if (!errorLogged) {
    printError(`Redis unavailable, cache disabled: ${err.message}`);
    errorLogged = true;
  }
});

export default client;
