/**
 * An SPF record that receivers reject, do not read to its end, or that lets the whole internet send must not be ready:
 * the sender would start a campaign and fail SPF everywhere (PIT-07). The records are typed here; DNS is not asked.
 */
import { describe, it, expect } from "vitest";
import { judgeReadiness } from "../../src/lib/alignment.js";

const judge = (spf: string): { ready: boolean; codes: string[] } => {
  const res = judgeReadiness({ domain: "example.com", spf, dkim: { s1: "v=DKIM1; p=abc" }, dmarc: "v=DMARC1; p=reject" });
  return { ready: res.ready, codes: res.findings.map((f) => f.code) };
};
const finds = (code: string, records: string[]): void => {
  for (const spf of records) {
    expect(judge(spf).ready, spf).toBe(false);
    expect(judge(spf).codes, spf).toContain(code);
  }
};

describe("verify and the SPF record", () => {
  it("stays ready for the forms that senders publish", () => {
    for (const spf of [
      "v=spf1 include:_spf.google.com ~all",
      "V=SPF1 Include:spf.protection.outlook.com -ALL",
      "v=spf1 include:u123.wl045.sendgrid.net. include:mail.zendesk.com ip4:198.51.100.0/24 ~all",
      "v=spf1 a mx ptr:example.com ip6:2001:db8::/32 -all",
      "v=spf1 a:mail.example.com/28//64 mx/24 ip4:198.51.0.0/16 ?all",
      "v=spf1 include:%{ir}.%{v}.%{d}.spf.has.pphosted.com ~all",
      "v=spf1 exists:%{i}._i.%{d}._d.espf.agari.com include:%{d}.02.spf-protect.example.net ~all",
      "v=spf1 include:xn--bcher-kva.xn--p1ai -all exp=explain._spf.%{d}",
      "v=spf1 redirect=_spf.example.com",
      "v=spf1  mx  -all ",
      "v=spf1",
    ]) {
      expect(judge(spf), spf).toMatchObject({ ready: true });
    }
  });

  it("is not ready with a term that receivers cannot read", () => {
    finds("spf-invalid", [
      "v=spf1 include:_spf.google.com~all",
      "v=spf1 include:_spf.google.com,include:amazonses.com ~all",
      "v=spf1 a:mail.example.com;mx ~all",
      "v=spf1 mx:example.com, ~all",
      "v=spf1 a:192.0.2.1 ~all",
      "v=spf1 include:https://_spf.google.com ~all",
      "v=spf1 ptr:localhost ~all",
      "v=spf1 exists:%{x}.example.com ~all",
      "v=spf1 redirect=_spf.example.com;",
      "v=spf1 redirect=a.example.com redirect=b.example.com",
      "v=spf1 ip4:192.0.2.0/024 ~all",
      "v=spf1include:_spf.google.com ~all",
      "v=spf1; include:_spf.google.com ~all",
      "v=spf1\u{a0}include:_spf.google.com ~all",
    ]);
  });

  it("is not ready with a term that receivers skip", () => {
    finds("spf-skipped", [
      "v=spf1 ~all include:_spf.google.com",
      "v=spf1 mx -all ip4:192.0.2.1",
      "v=spf1 redirect=_spf.example.com ~all",
      "v=spf1 include=_spf.google.com ~all",
      "v=spf1 ip4=192.0.2.1 ~all",
    ]);
  });

  it("is not ready with a term that lets servers all over the internet send", () => {
    finds("spf-open", [
      "v=spf1 a/0 -all",
      "v=spf1 mx:example.com/24//0 -all",
      "v=spf1 a:example.com//0 -all",
      "v=spf1 ip4:0.0.0.0/1 ip4:128.0.0.0/1 -all",
      "v=spf1 ip6:2000::/3 -all",
      "v=spf1 exists:example.com -all",
      "v=spf1 exists:%{d} -all",
    ]);
  });

  it("is not ready with an empty record", () => {
    finds("spf-missing", ["", " "]);
  });
});
