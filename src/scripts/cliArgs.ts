export function hasFlag(flag: string, argv: string[] = process.argv): boolean {
  return argv.includes(flag);
}

export function readOption(
  name: string,
  argv: string[] = process.argv,
): string | undefined {
  const index = argv.indexOf(name);
  if (index === -1) return undefined;
  const value = argv[index + 1];
  if (!value || value.startsWith("--")) return undefined;
  return value;
}
