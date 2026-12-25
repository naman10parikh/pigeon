/**
 * Every send carries an idempotency key (O-13 / PIT-15). An empty override, such as an unset shell
 * variable, must fall back to the derived key: the Resend SDK sends no header for an empty one.
 */
import { describe, it, expect } from "vitest";
import { runSendTest } from "../../src/commands/send-test.js";
import type { ProviderAdapter } from "../../src/lib/send.js";

async function keyUsed(idempotencyKey: string): Promise<string> {
  let seen = "";
  const provider: ProviderAdapter = {
    name: "mock",
    async sendTest(_msg, key) {
      seen = key;
      return { id: "mock_1", accepted: true, provider: "mock", idempotencyKey: key, testMode: true };
    },
  };
  await runSendTest({ to: "delivered@resend.dev", idempotencyKey }, { provider });
  return seen;
}

describe("send-test idempotency key override", () => {
  it("falls back to the derived key when the override is empty or blank", async () => {
    expect(await keyUsed("")).toMatch(/^pgn_[0-9a-f]{32}$/);
    expect(await keyUsed("   ")).toMatch(/^pgn_[0-9a-f]{32}$/);
  });

  it("keeps a real override", async () => {
    expect(await keyUsed("my-key")).toBe("my-key");
  });
});
