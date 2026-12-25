/**
 * The Resend adapter must report honestly whether mail left: a send with a key is real
 * (testMode: false), and the no-key stub is not (testMode: true). The SDK is mocked, so this test
 * never sends anything and needs no key.
 */
import { describe, it, expect, vi } from "vitest";
import { ResendProvider, RESEND_TEST_TO } from "../../src/lib/providers/resend.js";
import type { OutboundMessage } from "../../src/lib/send.js";

vi.mock("resend", () => ({
  Resend: class {
    emails = { send: async () => ({ data: { id: "mock_sdk_id" }, error: null }) };
  },
}));

const msg: OutboundMessage = {
  to: RESEND_TEST_TO,
  subject: "hello",
  html: "<p>hello</p>",
  stream: "transactional",
};

describe("ResendProvider reports whether the send was real", () => {
  it("with a key, the send is real: testMode is false", async () => {
    const res = await new ResendProvider("dummy").sendTest(msg, "idem-1");
    expect(res.id).toBe("mock_sdk_id");
    expect(res.testMode).toBe(false);
  });

  it("without a key, nothing is sent: testMode is true", async () => {
    const res = await new ResendProvider("").sendTest(msg, "idem-1");
    expect(res.id).toMatch(/^stub_/);
    expect(res.testMode).toBe(true);
  });
});
