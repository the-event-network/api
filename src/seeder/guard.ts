export interface SeedGuardOptions {
  env?: NodeJS.ProcessEnv;
  confirmDrop?: boolean;
}

export function assertSeedAllowed(options: SeedGuardOptions = {}): void {
  const env = options.env ?? process.env;
  const allowed = env.ALLOW_DESTRUCTIVE_SEED === "1";
  const confirmed = options.confirmDrop ?? false;
  if (!allowed || !confirmed) {
    throw new Error(
      "Refusing destructive seed: requires ALLOW_DESTRUCTIVE_SEED=1 and --confirm-drop",
    );
  }
}
