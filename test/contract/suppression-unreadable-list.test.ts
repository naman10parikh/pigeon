/**
 * An add must not destroy a suppression list it cannot read. Runs a copy of the module in a temp
 * folder, so the real logs/suppression.json is never touched.
 */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const TSX = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;

describe("suppression list that cannot be read", () => {
  it("keeps the old file when an add rewrites the list", () => {
    const root = mkdtempSync(join(tmpdir(), "pigeon-suppress-"));
    try {
      mkdirSync(join(root, "src", "lib"), { recursive: true });
      mkdirSync(join(root, "logs"));
      cpSync(join(process.cwd(), "src", "lib", "suppression.ts"), join(root, "src", "lib", "suppression.ts"));
      writeFileSync(join(root, "package.json"), '{"type":"module"}');
      writeFileSync(
        join(root, "add.ts"),
        'import { suppressAdd } from "./src/lib/suppression.ts";\nsuppressAdd("new@example.com");\n',
      );
      const damaged = '[{"address":"old@example.com","reason":"complaint","at":"2026-01-01T00:00:00.000Z"},';
      writeFileSync(join(root, "logs", "suppression.json"), damaged);

      const r = spawnSync(process.execPath, ["--import", TSX, join(root, "add.ts")], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);

      const texts = readdirSync(join(root, "logs")).map((f) => readFileSync(join(root, "logs", f), "utf8"));
      expect(texts.some((t) => t.includes("new@example.com"))).toBe(true);
      expect(texts).toContain(damaged);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);
});
