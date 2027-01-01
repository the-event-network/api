import { hasFlag, readOption } from "../src/scripts/cliArgs";

describe("cliArgs", () => {
  it("detects flags", () => {
    expect(hasFlag("--apply", ["node", "script", "--apply"])).toBe(true);
    expect(hasFlag("--apply", ["node", "script"])).toBe(false);
    expect(hasFlag("--dry-run", ["node", "script", "--dry-run"])).toBe(true);
  });

  it("reads spaced and inline option values", () => {
    expect(
      readOption("--out-dir", ["node", "script", "--out-dir", "/tmp/x"]),
    ).toBe("/tmp/x");
    expect(
      readOption("--out-dir", ["node", "script", "--out-dir=/tmp/x"]),
    ).toBe("/tmp/x");
    expect(
      readOption("--file", ["node", "script", "--file=backups/a.json.gz"]),
    ).toBe("backups/a.json.gz");
    expect(readOption("--out-dir", ["node", "script"])).toBeUndefined();
  });

  it("rejects options without a value", () => {
    expect(() =>
      readOption("--out-dir", ["node", "script", "--out-dir"]),
    ).toThrow("Missing value for --out-dir");
    expect(() =>
      readOption("--out-dir", ["node", "script", "--out-dir", "--uri", "x"]),
    ).toThrow("Missing value for --out-dir");
    expect(() =>
      readOption("--out-dir", ["node", "script", "--out-dir="]),
    ).toThrow("Missing value for --out-dir");
  });
});
