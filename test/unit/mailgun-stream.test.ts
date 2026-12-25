/**
 * Mailgun suspends the whole account for cold or bulk mail (PIT-02 / SCN-05), so both enforcement
 * points must refuse it: checkStream and the PreToolUse hook. The hook runs from a temporary copy, so
 * its audit line does not land in this repository's logs/runs.jsonl.
 */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkStream } from "../../src/lib/stream-policy.js";

function runHook(command: string): number | null {
  const dir = mkdtempSync(join(tmpdir(), "pigeon-hook-"));
  try {
    mkdirSync(join(dir, "hooks"));
    const hook = join(dir, "hooks", "stream-refuse-guard.sh");
    copyFileSync(join(process.cwd(), "hooks", "stream-refuse-guard.sh"), hook);
    const event = JSON.stringify({ tool_name: "Bash", tool_input: { command } });
    return spawnSync("bash", [hook], { input: event, encoding: "utf8" }).status;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("cold and marketing mail through Mailgun is refused (PIT-02)", () => {
  it("checkStream refuses cold and marketing, and still allows transactional", () => {
    expect(checkStream("cold", "mailgun").allowed).toBe(false);
    expect(checkStream("marketing", "Mailgun").allowed).toBe(false);
    expect(checkStream("transactional", "mailgun").allowed).toBe(true);
  });

  it("the hook blocks a cold send and lets a transactional one through", () => {
    expect(runHook("pigeon send-test --stream cold --provider mailgun")).toBe(2);
    expect(runHook("pigeon send-test --stream transactional --provider mailgun")).toBe(0);
  });
});
