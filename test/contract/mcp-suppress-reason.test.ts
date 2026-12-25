/** pigeon.suppress must refuse a reason outside the three the suppression list allows. */
import { beforeEach, describe, expect, it, vi } from "vitest";

// Mocked so the test never writes the real logs/suppression.json.
const { suppressAdd } = vi.hoisted(() => ({
  suppressAdd: vi.fn((address: string, reason: string) => ({ address, reason, at: "2026-01-01T00:00:00.000Z" })),
}));
vi.mock("../../src/lib/suppression.js", () => ({
  suppressAdd,
  suppressCheck: vi.fn(() => null),
  isSuppressed: vi.fn(() => false),
}));

import { callTool } from "../../src/mcp/tools.js";

describe("pigeon.suppress reason", () => {
  beforeEach(() => {
    suppressAdd.mockClear();
  });

  it("rejects an unknown reason and stores nothing", async () => {
    await expect(
      callTool("pigeon.suppress", { op: "add", address: "a@example.com", reason: "hard_bounce" }),
    ).rejects.toThrow("'reason' must be one of: hard-bounce, complaint, manual");
    expect(suppressAdd).not.toHaveBeenCalled();
  });

  it("stores an allowed reason", async () => {
    const res = await callTool("pigeon.suppress", {
      op: "add",
      address: "a@example.com",
      reason: "hard-bounce",
    });
    expect(res.isError).toBe(false);
    expect(suppressAdd).toHaveBeenCalledWith("a@example.com", "hard-bounce");
  });
});
