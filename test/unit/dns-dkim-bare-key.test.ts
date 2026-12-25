/** A DKIM record may leave out v= and k= (RFC 6376 §3.6.1). `dig` is mocked, so no network. */
import { describe, it, expect, vi } from "vitest";
import { resolveLive } from "../../src/lib/dns.js";
import { judgeReadiness } from "../../src/lib/alignment.js";

const records: Record<string, string> = {
  "acme.com": '"v=spf1 include:amazonses.com ~all"\n',
  "_dmarc.acme.com": '"v=DMARC1\\; p=reject"\n',
  "resend._domainkey.acme.com": '"p=MIGfMA0GCSq"\n',
  "google._domainkey.acme.com": '"v=DMARC1\\; p=none"\n',
};

vi.mock("node:child_process", () => ({
  execFile: (
    _cmd: string,
    args: string[],
    _opts: unknown,
    cb: (err: Error | null, out: { stdout: string }) => void,
  ) => cb(null, { stdout: records[args[args.length - 1] ?? ""] ?? "" }),
}));

describe("resolveLive DKIM", () => {
  it("finds a key record that has only p=, and ignores a record of another kind", async () => {
    const bundle = await resolveLive("acme.com");
    expect(bundle.dkim).toEqual({ resend: "p=MIGfMA0GCSq" });
    expect(judgeReadiness(bundle).ready).toBe(true);
  });
});
