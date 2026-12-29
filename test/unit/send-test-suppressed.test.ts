/**
 * send-test must not mail a person who bounced or complained (PIT-05): with a key it is a real send. The list is mocked,
 * so logs/ is never touched, and the provider only counts.
 */
import { describe, it, expect, vi } from "vitest";

vi.mock("../../src/lib/suppression.js", () => ({
  suppressCheck: (address: string) => {
    if (address.includes(",")) throw new Error("give exactly one email address");
    return address.includes("ann@") ? { address: "ann@example.com", reason: "complaint", at: "2026-06-21" } : null;
  },
}));

import { runSendTest } from "../../src/commands/send-test.js";
import type { ProviderAdapter } from "../../src/lib/send.js";

describe("send-test and the suppression list", () => {
  it("refuses a listed address before the provider is called, and still mails another", async () => {
    let sent = 0;
    const provider: ProviderAdapter = {
      name: "mock",
      async sendTest(_msg, key) {
        sent += 1;
        return { id: "mock_1", accepted: true, provider: "mock", idempotencyKey: key, testMode: true };
      },
    };
    const refused = await runSendTest({ to: "Ann <ann@example.com>" }, { provider });
    expect(refused.ok).toBe(false);
    expect(refused.data.reason).toMatch(/suppression list \(complaint/);
    await expect(runSendTest({ to: "bob@example.com, ann@example.com" }, { provider })).rejects.toThrow("exactly one");
    expect(sent).toBe(0);
    expect((await runSendTest({ to: "bob@example.com" }, { provider })).ok).toBe(true);
    expect(sent).toBe(1);
  });
});
