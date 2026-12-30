export function assertSeedAllowed(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV === "production" && env.ALLOW_DESTRUCTIVE_SEED !== "1") {
    throw new Error(
      "Refusing to seed in production without ALLOW_DESTRUCTIVE_SEED=1",
    );
  }
}
