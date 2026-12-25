/** Two SPF or two DMARC records are invalid, so verify must not say ready. `dig` is mocked. */
import { describe, it, expect, vi } from "vitest";
import { resolveLive } from "../../src/lib/dns.js";
import { judgeReadiness } from "../../src/lib/alignment.js";

const SPF = '"v=spf1 include:_spf.google.com ~all"\n';
const DMARC = '"v=DMARC1\\; p=reject"\n';
const DKIM = '"v=DKIM1\\; k=rsa\\; p=MIGfMA0GCSq"\n';

const records: Record<string, string> = {
  // An unrelated TXT record beside the SPF or DMARC record does not count as a duplicate.
  "good.com": '"site-verification=abc"\n' + SPF,
  "_dmarc.good.com": '"some other text"\n' + DMARC,
  "resend._domainkey.good.com": DKIM,
  "twospf.com": SPF + '"v=spf1 include:amazonses.com ~all"\n',
  "_dmarc.twospf.com": DMARC,
  "resend._domainkey.twospf.com": DKIM,
  "twodmarc.com": SPF,
  "_dmarc.twodmarc.com": DMARC + '"v=DMARC1\\; p=none"\n',
  "resend._domainkey.twodmarc.com": DKIM,
};

vi.mock("node:child_process", () => ({
  execFile: (
    _cmd: string,
    args: string[],
    _opts: unknown,
    cb: (err: Error | null, out: { stdout: string }) => void,
  ) => cb(null, { stdout: records[args[args.length - 1] ?? ""] ?? "" }),
}));

describe("resolveLive with duplicate records", () => {
  it("is ready with one SPF and one DMARC record", async () => {
    expect(judgeReadiness(await resolveLive("good.com")).ready).toBe(true);
  });

  it("is not ready with two SPF records", async () => {
    const res = judgeReadiness(await resolveLive("twospf.com"));
    expect(res.ready).toBe(false);
    expect(res.findings.map((f) => f.code)).toContain("spf-missing");
  });

  it("is not ready with two DMARC records", async () => {
    const res = judgeReadiness(await resolveLive("twodmarc.com"));
    expect(res.ready).toBe(false);
    expect(res.findings.map((f) => f.code)).toContain("dmarc-missing");
  });
});
