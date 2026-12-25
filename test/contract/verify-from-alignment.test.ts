/**
 * SCN-02: with no signingDomain hint (the live DNS path), DKIM signs as the verified domain, so a
 * different From: domain is not aligned.
 */
import { describe, it, expect } from "vitest";
import { judgeReadiness } from "../../src/lib/alignment.js";

const bundle = {
  domain: "mail.example.net",
  spf: "v=spf1 include:_spf.example.net ~all",
  dkim: { s1: "v=DKIM1; k=rsa; p=abc123" },
  dmarc: "v=DMARC1; p=reject",
};

describe("alignment against --from without a signing hint", () => {
  it("is not ready when From: is another organization's domain", () => {
    const r = judgeReadiness(bundle, { fromDomain: "example.com" });
    expect(r.aligned).toBe(false);
    expect(r.ready).toBe(false);
    expect(r.findings.map((f) => f.code)).toContain("dmarc-unaligned");
  });

  it("stays ready for the same domain and, in relaxed mode, its parent", () => {
    expect(judgeReadiness(bundle).ready).toBe(true);
    expect(judgeReadiness(bundle, { fromDomain: "example.net" }).ready).toBe(true);
  });
});
