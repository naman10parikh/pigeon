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

  it("answers a request whose text holds a line separator, as it is, and then the ping", () => {
    const name = ["one", "two"].join(String.fromCharCode(0x2028, 0x2029));
    const lines = [{ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name } }, { jsonrpc: "2.0", id: 1, method: "ping" }];
    const r = spawnSync(process.execPath, ["--import", "tsx", join(process.cwd(), "src", "mcp", "server.ts")], {
      encoding: "utf8",
      input: lines.map((l) => JSON.stringify(l)).join("\n"),
    });
    expect(r.stdout.trim().split("\n").map((l) => JSON.parse(l).id).sort()).toEqual([1, 2]);
  }, 30_000);
});
