/**
 * A text argument of the wrong type must be an error. Dropping it would use the default instead: a
 * marketing send would pass as transactional, and mail would go to the default inbox.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callTool } from "../../src/mcp/tools.js";

describe("MCP text arguments", () => {
  // No key, so no test here can send real mail.
  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("send_test rejects a stream that is not a string", async () => {
    await expect(callTool("pigeon.send_test", { stream: ["marketing"] })).rejects.toThrow(
      "'stream' must be a string",
    );
  });

  it("send_test rejects a recipient that is not a string", async () => {
    await expect(callTool("pigeon.send_test", { to: ["person@example.com"] })).rejects.toThrow(
      "'to' must be a string",
    );
  });

  it("warmup_plan rejects a numeric target instead of planning for the default", async () => {
    await expect(callTool("pigeon.warmup_plan", { targetVolume: 5000 })).rejects.toThrow(
      "'targetVolume' must be a string",
    );
  });

  it("still accepts a missing or null optional argument", async () => {
    const res = await callTool("pigeon.warmup_plan", { domain: null, targetVolume: "5000" });
    expect(res.isError).toBe(false);
    expect(res.content).toMatchObject({ targetVolume: 5000 });
  });
});
