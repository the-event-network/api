import client from "./client";

async function readKey(key: string): Promise<string | null> {
  try {
    return await client.get(key);
  } catch (err) {
    return null;
  }
}

async function writeKey(
  key: string,
  ttlSeconds: number,
  value: string,
): Promise<void> {
  try {
    await client.setex(key, ttlSeconds, value);
  } catch (err) {
    return;
  }
}

export async function getOrSet<T>(
  key: string,
  ttlSeconds: number,
  fn: () => Promise<T>,
): Promise<T> {
  const cached = await readKey(key);
  if (cached) {
    try {
      return JSON.parse(cached) as T;
    } catch (err) {
      await removeKey(key);
    }
  }

  const result = await fn();
  await writeKey(key, ttlSeconds, JSON.stringify(result));
  return result;
}

async function removeKey(key: string): Promise<void> {
  try {
    await client.del(key);
  } catch (err) {
    return;
  }
}

export async function del(key: string): Promise<void> {
  await removeKey(key);
}

export async function delPattern(pattern: string): Promise<boolean> {
  try {
    const keys: string[] = [];
    let cursor = "0";

    do {
      const [nextCursor, found] = await client.scan(
        cursor,
        "MATCH",
        pattern,
        "COUNT",
        100,
      );
      cursor = nextCursor;
      keys.push(...found);
    } while (cursor !== "0");

    if (keys.length > 0) await client.del(...keys);
    return true;
  } catch (err) {
    return false;
  }
}
