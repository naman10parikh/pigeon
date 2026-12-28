/**
 * An empty p= tag revokes a DKIM key (RFC 6376 section 3.6.1), so it must not count as DKIM present.
 */
import { describe, it, expect } from "vitest";
import { judgeReadiness } from "../../src/lib/alignment.js";

const base = { domain: "example.com", spf: "v=spf1 -all", dmarc: "v=DMARC1; p=reject" };

describe("revoked DKIM keys", () => {
  it("a domain with only revoked keys is not ready", () => {
    for (const record of ["v=DKIM1; p=", "v=DKIM1; p=;", "v=DKIM1; p=; k=rsa"]) {
      const r = judgeReadiness({ ...base, dkim: { google: record } });
      expect(r.dkim).toBe(false);
      expect(r.ready).toBe(false);
      expect(r.findings.map((f) => f.code)).toContain("dkim-missing");
    }
  });

  it("a record without a p= tag of its own holds no key", () => {
    for (const record of ["v=DKIM1; k=rsa", "v=DKIM1 k=rsa p=abc123"]) {
      expect(judgeReadiness({ ...base, dkim: { google: record } }).ready).toBe(false);
    }
  });

  it("one live key next to a revoked one still counts", () => {
    const dkim = { google: "v=DKIM1; p=", s1: "v=DKIM1; k=rsa; p=abc123" };
    expect(judgeReadiness({ ...base, dkim }).ready).toBe(true);
  });
});
