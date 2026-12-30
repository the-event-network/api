const store = new Map<string, string>();

function patternToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .split("*")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${escaped}$`);
}

export function resetFakeRedis(): void {
  store.clear();
}

export function readFakeRedis(key: string): string | undefined {
  return store.get(key);
}

export function fakeRedisKeys(): string[] {
  return Array.from(store.keys());
}

export class FakeRedis {
  status = "ready";

  on(_event: string, _listener: (...args: unknown[]) => void): this {
    return this;
  }

  async connect(): Promise<void> {
    this.status = "ready";
  }

  async disconnect(): Promise<void> {
    this.status = "end";
  }

  async quit(): Promise<"OK"> {
    this.status = "end";
    return "OK";
  }

  async get(key: string): Promise<string | null> {
    return store.get(key) ?? null;
  }

  async setex(key: string, _ttl: number, value: string): Promise<"OK"> {
    store.set(key, value);
    return "OK";
  }

  async del(...keys: string[]): Promise<number> {
    let removed = 0;
    for (const key of keys) {
      if (store.delete(key)) removed += 1;
    }
    return removed;
  }

  async scan(
    _cursor: string,
    _matchKeyword: string,
    pattern: string,
    _countKeyword: string,
    _count: number,
  ): Promise<[string, string[]]> {
    const regex = patternToRegExp(pattern);
    const keys = Array.from(store.keys()).filter((key) => regex.test(key));
    return ["0", keys];
  }
}

export default FakeRedis;
