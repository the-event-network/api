export function databaseNameFromUri(uri: string | undefined): string | null {
  if (!uri) return null;
  const withoutScheme = uri.replace(/^mongodb(?:\+srv)?:\/\//i, "");
  const pathStart = withoutScheme.indexOf("/");
  if (pathStart === -1) return null;
  const pathOnly = withoutScheme.slice(pathStart + 1).split("?")[0];
  const dbName = pathOnly.split("/")[0].trim();
  if (!dbName) return null;
  try {
    return decodeURIComponent(dbName);
  } catch {
    return dbName;
  }
}

function unfilledPlaceholderKeys(env: NodeJS.ProcessEnv): string[] {
  return Object.entries(env)
    .filter(
      ([, value]) => typeof value === "string" && /\{\{[^}]*\}\}/.test(value),
    )
    .map(([key]) => key)
    .sort();
}

export function assertEnvironmentTarget(
  env: NodeJS.ProcessEnv = process.env,
): void {
  const nodeEnv = env.NODE_ENV ?? "";
  const dbName = databaseNameFromUri(env.MONGODB_URI);
  const isStagingDb = dbName !== null && dbName.endsWith("_staging");

  if (nodeEnv === "staging" && !isStagingDb) {
    throw new Error(
      `Refusing to run staging against database "${dbName ?? ""}": staging requires a database name ending in _staging`,
    );
  }

  if (nodeEnv === "production" && isStagingDb) {
    throw new Error(
      `Refusing to run production against staging database "${dbName ?? ""}"`,
    );
  }

  if (nodeEnv === "staging") {
    const pending = unfilledPlaceholderKeys(env);
    if (pending.length > 0) {
      throw new Error(
        `Refusing to run staging with unfilled placeholders: ${pending.join(", ")}`,
      );
    }
  }
}
