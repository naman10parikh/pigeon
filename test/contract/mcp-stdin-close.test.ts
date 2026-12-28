/**
 * The MCP server answers a call that is still running when stdin closes. Runs the source through tsx,
 * with a slow stand-in for `dig` that finds no records, so it needs no network and no build.
 */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

describe("MCP server on stdin close", () => {
  it("replies to a running call before it exits", () => {
    const dir = mkdtempSync(join(tmpdir(), "pigeon-dig-"));
    try {
      writeFileSync(join(dir, "dig"), "#!/bin/sh\n/bin/sleep 0.1\n", { mode: 0o755 });
      const request = {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "pigeon.verify", arguments: { domain: "example.com" } },
      };
      const r = spawnSync(
        process.execPath,
        ["--import", "tsx", join(process.cwd(), "src", "mcp", "server.ts")],
        {
          encoding: "utf8",
          input: JSON.stringify(request) + "\n",
          env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH ?? ""}` },
          timeout: 20000,
        },
      );
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('"id":1');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 25000);

  it("sends a long answer whole when the input closes right after the request", () => {
    const r = spawnSync(process.execPath, ["--import", "tsx", join(process.cwd(), "src", "mcp", "server.ts")], {
      encoding: "utf8",
      input: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "y".repeat(200_000) }),
    });
    expect(JSON.parse(r.stdout).id).toBe(1);
  }, 25000);
});
