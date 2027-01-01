import "../config/loadEnv";
import { assertEnvironmentTarget } from "../config/envGuard";
import { Category } from "../models";
import categories from "../seeder/categories.json";
import { printError, printLine } from "../utils/cli";
import { readOption } from "./cliArgs";
import { DEFAULT_MONGODB_URI, withMongoConnection } from "./mongoConnection";

export interface SeedBaseOptions {
  uri?: string;
}

export interface SeedBaseResult {
  created: number;
  existing: number;
  total: number;
}

export async function seedBase(
  options: SeedBaseOptions = {},
): Promise<SeedBaseResult> {
  const names: string[] = categories;
  const total = names.length;
  const uri = options.uri ?? process.env.MONGODB_URI ?? DEFAULT_MONGODB_URI;
  assertEnvironmentTarget({ ...process.env, MONGODB_URI: uri });

  return withMongoConnection(uri, async () => {
    const existingDocs = await Category.find({ name: { $in: names } }).select(
      "name",
    );
    const existingNames = new Set(
      existingDocs.map((category) => category.name),
    );
    const missing = names.filter((name) => !existingNames.has(name));

    if (missing.length > 0) {
      await Category.bulkWrite(
        missing.map((name) => ({
          updateOne: {
            filter: { name },
            update: { $setOnInsert: { name } },
            upsert: true,
          },
        })),
      );
    }

    const result: SeedBaseResult = {
      created: missing.length,
      existing: total - missing.length,
      total,
    };
    printLine(
      `seed:base created=${result.created} existing=${result.existing} total=${result.total}`,
    );
    return result;
  });
}

async function main(): Promise<void> {
  try {
    await seedBase({ uri: readOption("--uri") });
  } catch (err) {
    printError(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}

if (require.main === module) {
  void main();
}
