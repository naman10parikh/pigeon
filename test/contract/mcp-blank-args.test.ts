/**
 * A blank stream or recipient, such as an unset variable, must be an error. Dropping it would send the
 * mail as transactional, or to the default inbox, and report success.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callTool } from "../../src/mcp/tools.js";

describe("MCP blank stream and recipient", () => {
  // No key, so no test here can send real mail.
  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("send_test rejects a blank stream", async () => {
    await expect(
      callTool("pigeon.send_test", { to: "delivered@resend.dev", stream: "" }),
    ).rejects.toThrow("'stream' must not be blank");
  });

  it("send_test rejects a blank recipient", async () => {
    await expect(callTool("pigeon.send_test", { to: "" })).rejects.toThrow("'to' must not be blank");
  });

  it("still uses the defaults when both are left out", async () => {
    const res = await callTool("pigeon.send_test", {});
    expect(res.isError).toBe(false);
  });
});
