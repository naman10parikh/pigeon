/**
 * An add takes exactly one address; anything else must fail, not report success. Runs a copy of the
 * module in a temp folder, so the real logs/suppression.json is never touched.
 */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const TSX = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;

const CASES: Array<[input: string, expected: string]> = [
  ["ann@example.com, bob@example.com", "refused"],
  ["Ann <ann@example.com>, Bob <bob@example.com>", "refused"],
  ["Ann ann@example.com", "refused"],
  ["", "refused"],
  ["Ann <ann@example.com>", "ann@example.com"],
  ['"Smith, Bob" <bob@example.com>', "bob@example.com"],
  [" Eve+news@example.com ", "eve+news@example.com"],
];

describe("suppressAdd input", () => {
  it("refuses several addresses or none, and accepts one", () => {
    const root = mkdtempSync(join(tmpdir(), "pigeon-suppress-"));
    try {
      mkdirSync(join(root, "src", "lib"), { recursive: true });
      cpSync(join(process.cwd(), "src", "lib", "suppression.ts"), join(root, "src", "lib", "suppression.ts"));
      writeFileSync(join(root, "package.json"), '{"type":"module"}');
      writeFileSync(
        join(root, "add.ts"),
        [
          'import { suppressAdd } from "./src/lib/suppression.ts";',
          `const inputs: string[] = ${JSON.stringify(CASES.map(([input]) => input))};`,
          "const out = inputs.map((input) => {",
          '  try { return suppressAdd(input).address; } catch { return "refused"; }',
          "});",
          "process.stdout.write(JSON.stringify(out));",
          "",
        ].join("\n"),
      );
      const r = spawnSync(process.execPath, ["--import", TSX, join(root, "add.ts")], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      expect(JSON.parse(r.stdout)).toEqual(CASES.map(([, expected]) => expected));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);
});
