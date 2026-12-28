/** RFC 7489 section 6.6.3: receivers ignore a DMARC record that has no valid p= tag and no rua= tag. */
import { describe, it, expect } from "vitest";
import { judgeReadiness } from "../../src/lib/alignment.js";

const judge = (dmarc: string) =>
  judgeReadiness({
    domain: "example.com",
    spf: "v=spf1 -all",
    dkim: { s1: "v=DKIM1; k=rsa; p=abc123" },
    dmarc,
  });

describe("DMARC record without a valid policy", () => {
  it("is not ready", () => {
    const noSemicolon = ["v=DMARC1 p=reject", "v=DMARC1; p=reject rua=mailto:dmarc@example.com"];
    for (const record of ["v=DMARC1; p=rejct", "v=DMARC1; adkim=s", "v=DMARC1; sp=reject", ...noSemicolon]) {
      const r = judge(record);
      expect(r.dmarc).toBe(false);
      expect(r.ready).toBe(false);
      expect(r.findings.map((f) => f.code)).toContain("dmarc-missing");
    }
  });

  it("counts as p=none when it asks for reports", () => {
    const r = judge("v=DMARC1; rua=mailto:dmarc@example.com");
    expect(r.ready).toBe(true);
    expect(r.findings.map((f) => f.code)).toContain("dmarc-p-none");
  });

  it("stays ready with a valid policy", () => {
    expect(judge("v=DMARC1; p=reject").ready).toBe(true);
  });
});
