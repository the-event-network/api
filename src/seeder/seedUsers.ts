import seedData from "./data.json";

export interface SeedUserRecord {
  username: string;
  email: string;
}

export function seedUsers(): SeedUserRecord[] {
  return seedData.users as SeedUserRecord[];
}
