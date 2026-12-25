/**
 * CLI and MCP parity: every CLI verb has one MCP tool, except the CLI-only verbs, and no MCP tool
 * lacks a CLI verb. The verbs come from the real `pigeon --help`, so a new verb cannot be missed.
 * Spawns the BUILT CLI (dist/cli.js), so run `pnpm build` first (CI builds before it tests).
 */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { toolNames } from "../../src/mcp/tools.js";

const CLI = join(process.cwd(), "dist", "cli.js");

/** `help` is commander's own; the other three are CLI only (AGENTS.md). */
const CLI_ONLY = new Set(["help", "inbound", "doctor", "serve"]);

/** Verbs whose tool name also carries the sub-verb, e.g. `warmup plan` is `pigeon.warmup_plan`. */
const SUB_VERB: Record<string, string> = {
  unsubscribe: "gen",
  warmup: "plan",
  webhook: "verify",
  migrate: "plan",
};

function cliVerbs(): string[] {
  const r = spawnSync("node", [CLI, "--help"], { encoding: "utf8" });
  expect(r.status).toBe(0);
  const commands = r.stdout.split("Commands:")[1] ?? "";
  // A verb line is indented by exactly two spaces; wrapped descriptions are indented further.
  return [...commands.matchAll(/^ {2}([a-z][a-z-]*)/gm)].map((m) => m[1] ?? "");
}

describe("CLI and MCP parity", () => {
  it("the MCP tools are the CLI verbs minus the CLI-only ones", () => {
    const expected = cliVerbs()
      .filter((v) => !CLI_ONLY.has(v))
      .map((v) => `pigeon.${(SUB_VERB[v] ? `${v}_${SUB_VERB[v]}` : v).replaceAll("-", "_")}`);
    expect([...toolNames()].sort()).toEqual(expected.sort());
  });
});
