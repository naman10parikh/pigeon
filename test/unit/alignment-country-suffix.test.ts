/** Two companies under co.uk or com.au are different organizations, so they do not align (SCN-02). */
import { describe, it, expect } from "vitest";
import { judgeReadiness } from "../../src/lib/alignment.js";

const judge = (domain: string, fromDomain: string) =>
  judgeReadiness(
    {
      domain,
      spf: "v=spf1 -all",
      dkim: { s1: "v=DKIM1; k=rsa; p=abc123" },
      dmarc: "v=DMARC1; p=reject",
    },
    { fromDomain },
  );

describe("relaxed alignment under a country suffix", () => {
  it("does not align two different companies", () => {
    expect(judge("vendor.co.uk", "shop.co.uk").ready).toBe(false);
    expect(judge("mail.vendor.com.au", "shop.com.au").ready).toBe(false);
  });

  it("still aligns a subdomain with its parent", () => {
    expect(judge("mail.shop.co.uk", "shop.co.uk").ready).toBe(true);
    expect(judge("mail.example.com", "example.com").ready).toBe(true);
  });
});
