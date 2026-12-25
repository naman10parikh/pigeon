/**
 * Processes that add to the suppression list at the same moment must not lose each other's entries.
 * Runs a copy of the module in a temp folder, so the real logs/suppression.json is never touched.
 */
import { describe, it, expect } from "vitest";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const TSX = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;
const PROCESSES = 6;
const ADDS = 20;

describe("suppression list with several writers", () => {
  it("keeps every address", async () => {
    const root = mkdtempSync(join(tmpdir(), "pigeon-suppress-"));
    try {
      mkdirSync(join(root, "src", "lib"), { recursive: true });
      cpSync(join(process.cwd(), "src", "lib", "suppression.ts"), join(root, "src", "lib", "suppression.ts"));
      writeFileSync(join(root, "package.json"), '{"type":"module"}');
      writeFileSync(
        join(root, "add.ts"),
        [
          'import { suppressAdd } from "./src/lib/suppression.ts";',
          "const [, , who, startAt] = process.argv;",
          "while (Date.now() < Number(startAt)) { /* start together */ }",
          `for (let i = 0; i < ${ADDS}; i++) suppressAdd(\`p\${who}-\${i}@example.com\`, "hard-bounce");`,
          "",
        ].join("\n"),
      );

      const startAt = String(Date.now() + 3_000);
      const codes = await Promise.all(
        Array.from(
          { length: PROCESSES },
          (_, who) =>
            new Promise<number | null>((resolve, reject) => {
              const child = spawn(process.execPath, ["--import", TSX, join(root, "add.ts"), String(who), startAt], {
                stdio: "ignore",
              });
              child.on("error", reject);
              child.on("exit", resolve);
            }),
        ),
      );
      expect(codes).toEqual(Array(PROCESSES).fill(0));

      const list = JSON.parse(readFileSync(join(root, "logs", "suppression.json"), "utf8")) as Array<{ address: string }>;
      expect(new Set(list.map((e) => e.address)).size).toBe(PROCESSES * ADDS);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 60_000);
});
