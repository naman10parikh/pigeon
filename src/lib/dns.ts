/**
 * DNS auth resolution — dig SPF/DKIM/DMARC out-of-band (O-11: never trust a provider's
 * cached "verified" flag; PIT-04/PIT-21/SCN-18). Supports a vendored fixture for the
 * reproducible $0 CI merge-gate (PLAN §5 / RQ-1).
 *
 * Pure-ish: the live path shells out to `dig` (read-only DNS query, no mutation — distinct
 * from the mutating provider /verify endpoint pigeon REFUSES to poll). The fixture path is
 * deterministic and offline.
 */
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { isIPv4, isIPv6 } from "node:net";
import { promisify } from "node:util";
import { z } from "zod";

const execFileAsync = promisify(execFile);

/** The raw DNS records pigeon needs to judge readiness, normalized across live + fixture. */
export interface DnsBundle {
  domain: string;
  /** The SPF TXT record value (e.g. "v=spf1 include:_spf.resend.com ~all"), or null if absent. */
  spf: string | null;
  /**
   * DKIM record values keyed by selector (e.g. { "resend": "v=DKIM1; k=rsa; p=..." }).
   * Empty object = no DKIM found.
   */
  dkim: Record<string, string>;
  /** The DMARC TXT record value (e.g. "v=DMARC1; p=reject; adkim=s; aspf=s"), or null. */
  dmarc: string | null;
}

/**
 * A DNS fixture file (eval/fixtures/dns/*.json) describing published records for a domain so
 * `verify --dns-fixture` is reproducible in CI without a live domain.
 */
export const DnsFixtureSchema = z.object({
  domain: z.string(),
  spf: z.string().nullable(),
  dkim: z.record(z.string(), z.string()),
  dmarc: z.string().nullable(),
  /** Optional: which selector the From: domain's mail actually signs with (for alignment). */
  signingDomain: z.string().optional(),
  /** Optional: the envelope MAIL FROM domain (Return-Path) — drives SPF alignment. */
  envelopeFrom: z.string().optional(),
});
export type DnsFixture = z.infer<typeof DnsFixtureSchema>;

/** Load + validate a vendored DNS fixture from disk. Throws on malformed input (chaos: corrupt). */
export function loadDnsFixture(path: string): DnsFixture {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`could not read DNS fixture at ${path}: ${msg}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`DNS fixture at ${path} is not valid JSON`);
  }
  const result = DnsFixtureSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `DNS fixture at ${path} is malformed: ${result.error.issues
        .map((i) => i.message)
        .join("; ")}`,
    );
  }
  return result.data;
}

/** Convert a validated fixture into the common DnsBundle shape. */
export function bundleFromFixture(fx: DnsFixture): DnsBundle {
  return { domain: fx.domain, spf: fx.spf, dkim: fx.dkim, dmarc: fx.dmarc };
}

/** Run a single `dig +short TXT <name>` lookup, returning unquoted joined TXT chunks. */
async function digTxt(name: string): Promise<string[]> {
  try {
    const { stdout } = await execFileAsync("dig", ["+short", "TXT", name], {
      timeout: 8000,
    });
    return stdout
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
      // dig wraps long TXT in per-string quotes: "v=spf1 ..." "...more..." → join + unquote.
      .map((l) => l.replace(/"\s+"/g, "").replace(/^"|"$/g, ""));
  } catch (err) {
    // No dig at all means nothing was checked, so do not report the records as absent.
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error("`dig` is not installed or not on PATH, so DNS was not checked");
    }
    return []; // no record / NXDOMAIN / timeout → treated as absent, not a crash
  }
}

/**
 * Resolve SPF/DKIM/DMARC for a domain live via `dig`. Best-effort: a missing record is null,
 * not an error (the readiness judgment lives in alignment.ts). `selectors` lets the caller probe
 * known DKIM selectors (e.g. ["resend", "google", "k1", "s1"]).
 */
export async function resolveLive(
  domain: string,
  selectors: string[] = ["resend", "google", "k1", "s1", "selector1", "selector2"],
): Promise<DnsBundle> {
  // dig reads a leading "-", "+" or "@" as an option or a server ("-f<path>" sends a file's lines as queries).
  if (/^[-+@]/.test(domain)) throw new Error(`"${domain}" is not a domain name`);
  const root = await digTxt(domain);
  // Two or more SPF records are a permerror (RFC 7208 §4.5), so only a single one counts.
  const spfRecords = root.filter((r) => r.toLowerCase().startsWith("v=spf1"));
  const spf = spfRecords.length === 1 ? (spfRecords[0] ?? null) : null;

  // Receivers skip DMARC when a domain publishes more than one record (RFC 7489 §6.6.3).
  const dmarcRecords = (await digTxt(`_dmarc.${domain}`)).filter((r) =>
    r.toLowerCase().startsWith("v=dmarc1"),
  );
  const dmarc = dmarcRecords.length === 1 ? (dmarcRecords[0] ?? null) : null;

  const dkim: Record<string, string> = {};
  for (const sel of selectors) {
    const recs = await digTxt(`${sel}._domainkey.${domain}`);
    // v= and k= are optional (RFC 6376 §3.6.1): Resend publishes a bare "p=...". Another v= is not DKIM.
    const hit = recs.find((r) => /v=dkim1|k=rsa|^(?!v=)(?:.*;)?\s*p\s*=/i.test(r));
    if (hit) dkim[sel] = hit;
  }

  return { domain, spf, dkim, dmarc };
}

/** An SPF record's version, then its terms. Only a space can stand between two of them (RFC 7208 §4.6.1). */
function spfWords(spf: string | null): string[] {
  return (spf ?? "").split(/ +/).filter(Boolean);
}

/** The first SPF term a receiver cannot read. One is enough for a permerror on all mail (RFC 7208 §4.6). */
export function spfUnreadableTerm(spf: string | null): string | null {
  const prefix = (text: string | undefined, max: number): boolean =>
    text === undefined || (/^(?:0|[1-9]\d{0,2})$/.test(text) && Number(text) <= max);
  // A name is labels and macros with single dots between them, and ends in a label such as "com" or in a macro (§7.1).
  // "a.com~all", "a.com;" and "192.0.2.1" are none.
  const name = (text: string): boolean => {
    const macrosAsBlanks = text.replace(/%(?:[%_-]|\{[slodiphv](?:[1-9]\d*)?r?[-.+,/_=]*\})/gi, " ");
    return /^(?:[\w -]+\.)*(?:[\w -]+\.(?!\d+\.?$)[a-z\d](?:[a-z\d-]*[a-z\d])?\.?|[\w -]* )$/i.test(macrosAsBlanks);
  };
  const readable = (term: string): boolean => {
    // A name with "=" is a modifier. Receivers skip the ones they do not know, but these two need a value.
    const modifier = /^([a-z][a-z0-9._-]*)=(.*)$/i.exec(term);
    if (modifier) return !/^(?:redirect|exp)$/i.test(modifier[1] ?? "") || name(modifier[2] ?? "");
    const m = term.replace(/^[+\-~?]/, "");
    const ip = /^ip([46]):([^/]+)(?:\/(.*))?$/i.exec(m);
    if (ip) return ip[1] === "4" ? isIPv4(ip[2] ?? "") && prefix(ip[3], 32) : isIPv6(ip[2] ?? "") && prefix(ip[3], 128);
    const host = /^(?:a|mx)(?::([^/]*))?(?:\/(\d+))?(?:\/\/(\d+))?$/i.exec(m);
    if (host) return (host[1] === undefined || name(host[1])) && prefix(host[2], 32) && prefix(host[3], 128);
    const named = /^(?:include|exists|ptr):(.*)$/i.exec(m)?.[1];
    return named === undefined ? /^(?:all|ptr)$/i.test(m) : name(named);
  };
  const [version = "v=spf1", ...terms] = spfWords(spf);
  if (!/^v=spf1$/i.test(version)) return version; // "v=spf1include:a.com" is no SPF record at all (§4.5)
  const second = (term: string, i: number): boolean => {
    const once = /^(?:redirect|exp)=/i.exec(term)?.[0].toLowerCase(); // may stand only once (§6)
    return once !== undefined && terms.slice(0, i).some((t) => t.toLowerCase().startsWith(once));
  };
  return terms.find((term, i) => !readable(term) || second(term, i)) ?? null;
}

/** The first SPF term that receivers skip, so mail from the sender it names fails (RFC 7208 §5.1, §6). */
export function spfSkippedTerm(spf: string | null): string | null {
  const terms = spfWords(spf).slice(1);
  const isAll = (term: string): boolean => /^[+\-~?]?all$/i.test(term);
  const end = terms.findIndex(isAll);
  const skipped = (term: string, i: number): boolean => {
    // "include=a.com" is a typo of "include:a.com", and reads as a modifier nobody knows.
    if (/^(?:all|a|mx|ptr|include|exists|ip[46])=/i.test(term)) return true;
    // With an "all" in the record, redirect= counts nowhere, and no mechanism counts after it.
    return end >= 0 && (/^redirect=/i.test(term) || (i > end && !isAll(term) && !/^[a-z][a-z0-9._-]*=/i.test(term)));
  };
  return terms.find(skipped) ?? null;
}

/** The SPF term that lets servers all over the internet send as this domain, if there is one. */
export function spfOpenTerm(spf: string | null): string | null {
  const open = (term: string): boolean => {
    const [, kind = "", name = "", one, two] =
      /^\+?(all|a|mx|ip4|ip6|exists)(?::([^/]*))?(?:\/(\d+))?(?:\/\/(\d+))?$/.exec(term.toLowerCase()) ?? [];
    const [v4, v6] = kind === "ip6" ? [undefined, one] : [one, two];
    // No sender owns more than a /8 of IPv4 or a /16 of IPv6, and two halves of the internet are all of it.
    if (kind === "all" || Number(v4 ?? 32) < 8 || Number(v6 ?? 128) < 16) return true;
    return kind === "exists" && !/%\{[ilshp]/.test(name); // with no macro about the sender, everybody gets the same answer
  };
  return spfWords(spf).find(open) ?? null;
}

/**
 * Count the DNS lookups an SPF record costs (SCN-03 / PIT-07: the hard 10-lookup ceiling).
 * Counts the lookup-consuming mechanisms: include, a, mx, ptr, exists, redirect. This is a
 * shallow first-level count (does not recurse into includes — flagged as the known limit).
 */
export function spfLookupCount(spf: string | null): number {
  if (!spf) return 0;
  const tokens = spf.split(/\s+/);
  let n = 0;
  for (const t of tokens) {
    const m = t.toLowerCase().replace(/^[+\-~?]/, "");
    if (
      m.startsWith("include:") ||
      m.startsWith("a:") ||
      m.startsWith("a/") ||
      m === "a" ||
      m.startsWith("mx:") ||
      m.startsWith("mx/") ||
      m === "mx" ||
      m.startsWith("ptr") ||
      m.startsWith("exists:") ||
      m.startsWith("redirect=")
    ) {
      n += 1;
    }
  }
  return n;
}
