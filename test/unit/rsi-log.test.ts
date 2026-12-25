/** The RSI run's audit line must carry a time, like every other line in logs/runs.jsonl. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

describe("rsi.workflow.js", () => {
  let dir: string;

  // Run a copy in a temporary folder with a passing stub eval, so the real log is not touched.
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "pigeon-rsi-"));
    mkdirSync(join(dir, "workflows"));
    copyFileSync(
      join(process.cwd(), "workflows", "rsi.workflow.js"),
      join(dir, "workflows", "rsi.workflow.js"),
    );
    writeFileSync(join(dir, "dsip.json"), JSON.stringify({ levelTarget: "L1" }));
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "rsi-stub", version: "0.0.0", type: "module", scripts: { eval: "exit 0" } }),
    );
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("records when the run happened", () => {
    execFileSync("node", [join(dir, "workflows", "rsi.workflow.js")], { cwd: dir, stdio: "pipe" });
    const line = JSON.parse(readFileSync(join(dir, "logs", "runs.jsonl"), "utf8").trim());
    expect(line).toMatchObject({ verb: "rsi", outcome: "ok" });
    expect(line.ts).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  }, 30_000);
});
