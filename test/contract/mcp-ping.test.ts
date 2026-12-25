/** The MCP protocol requires an empty result for `ping`; clients use it as a health check. */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

describe("MCP ping", () => {
  it("answers with an empty result", () => {
    const r = spawnSync(process.execPath, ["--import", "tsx", join(process.cwd(), "src", "mcp", "server.ts")], {
      encoding: "utf8",
      input: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) + "\n",
    });
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ jsonrpc: "2.0", id: 1, result: {} });
  }, 30_000);
});
