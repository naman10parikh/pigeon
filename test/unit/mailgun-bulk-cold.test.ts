/** Mailgun bans unsolicited mail on every plan (PIT-02), so its bulk sending takes marketing mail but never cold mail. */
import { describe, expect, it } from "vitest";
import { checkStream } from "../../src/lib/stream-policy.js";

describe("cold mail through Mailgun's bulk sending", () => {
  it("is refused in every spelling, and opted-in marketing mail is still allowed", () => {
    for (const name of ["mailgun-bulk", "Mailgun Bulk", "mailgun_bulk"]) {
      expect(checkStream("cold", name).allowed, name).toBe(false);
      expect(checkStream("marketing", name).allowed, name).toBe(true);
    }
  });

  it("is not named as a provider that permits cold mail", () => {
    const { reason } = checkStream("cold", "zeptomail");
    expect(reason).not.toContain("mailgun");
    expect(reason).toContain("sendgrid");
  });
});
