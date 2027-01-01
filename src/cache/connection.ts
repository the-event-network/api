import client from "./client";
import { printError } from "../utils/cli";

function waitForReady(): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (ready: boolean): void => {
      client.removeListener("ready", onReady);
      client.removeListener("error", onFailure);
      client.removeListener("end", onFailure);
      resolve(ready);
    };
    const onReady = (): void => finish(true);
    const onFailure = (): void => finish(false);
    client.once("ready", onReady);
    client.once("error", onFailure);
    client.once("end", onFailure);
  });
}

export async function ensureCacheConnected(): Promise<boolean> {
  const status = client.status;
  if (status === "ready") return true;
  if (status === "reconnecting") return false;
  if (status === "connecting" || status === "connect") return waitForReady();
  if (status === "wait" || status === "end") {
    try {
      await client.connect();
    } catch {
      return false;
    }
    return client.status === "ready";
  }
  return false;
}

export async function disconnectCache(): Promise<void> {
  const status = client.status;
  if (status === "wait" || status === "end") return;
  try {
    await client.disconnect();
  } catch (err) {
    printError(
      `cache disconnect failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
