/**
 * An argument the tool does not have must be an error. Ignoring it would use the default instead: `tag` is the
 * stream's name in stream_check, so send_test would send a marketing mail as transactional.
 */
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callTool } from "../../src/mcp/tools.js";

describe("MCP arguments the tool does not have", () => {
  // No key, so no test here can send real mail.
  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("send_test rejects the stream under stream_check's name for it", async () => {
    await expect(callTool("pigeon.send_test", { tag: "marketing" })).rejects.toThrow("has no argument 'tag'");
  });

  it("warmup_plan rejects the command line's name for the target instead of planning for the default", async () => {
    await expect(callTool("pigeon.warmup_plan", { target: "5000" })).rejects.toThrow("has no argument 'target'");
  });

  it("the server rejects arguments sent as text instead of using every default", () => {
    const call = { name: "pigeon.warmup_plan", arguments: JSON.stringify({ targetVolume: "5000" }) };
    const r = spawnSync(process.execPath, ["--import", "tsx", join(process.cwd(), "src", "mcp", "server.ts")], {
      encoding: "utf8",
      input: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: call }) + "\n",
      env: { ...process.env, RESEND_API_KEY: "" },
    });
    expect(JSON.parse(r.stdout).result.isError).toBe(true);
  }, 30_000);
});
