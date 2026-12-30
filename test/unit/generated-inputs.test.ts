/** Rules that must hold for any input, tried on generated ones: `suppress`, `stream-check` and `verify` decide
 * what gets mailed. Seeded, so a failing input comes back. node:fs is memory, so logs/ is never touched. */
import { domainToASCII } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

const files = vi.hoisted(() => new Map<string, string>());

vi.mock("node:fs", () => {
  const fs = {
    existsSync: (p: string) => files.has(p),
    mkdirSync: () => undefined,
    rmdirSync: () => undefined,
    renameSync: (from: string, to: string) => void (files.set(to, files.get(from) ?? ""), files.delete(from)),
    readFileSync: (p: string) => files.get(p) ?? "",
    writeFileSync: (p: string, data: string) => void files.set(p, data),
    appendFileSync: () => undefined,
    copyFileSync: (from: string, to: string) => void files.set(to, files.get(from) ?? ""),
    readdirSync: (dir: string) => [...files.keys()].filter((p) => p.startsWith(dir + "/")).map((p) => p.slice(dir.length + 1)),
  };
  return { ...fs, default: fs };
});

import { runSuppress } from "../../src/commands/suppress.js";
import { judgeReadiness } from "../../src/lib/alignment.js";
import { spfLookupCount } from "../../src/lib/dns.js";
import { checkStream } from "../../src/lib/stream-policy.js";

const RUNS = 1000;
let state = 1;
/** A whole number from 0 to n - 1 (mulberry32). */
const below = (n: number): number => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) % n;
};
const pick = <T,>(xs: readonly T[]): T => xs[below(xs.length)] as T;
const some = <T,>(n: number, make: () => T): T[] => Array.from({ length: n }, make);
/** On a break, print the input. Comparing first keeps thousands of passing checks fast. */
const holds = (got: unknown, want: unknown, input: unknown): void => {
  if (got !== want) expect(got, `input: ${JSON.stringify(input)}`).toBe(want);
};
const cased = (s: string): string => pick([s, s.toUpperCase(), s.slice(0, 1).toUpperCase() + s.slice(1)]);

/** What the caller learns: "suppressed", "not suppressed", or "refused" (a failed result or an error). */
const say = (op: string, text: string): string => {
  try {
    const res = runSuppress(op, text, {});
    return !res.ok ? "refused" : res.data.suppressed ? "suppressed" : "not suppressed";
  } catch {
    return "refused";
  }
};
const LOCALS = ["ann", "bob.lee", "eve+news", "o'brien", "γιωργος", "用户", "😀", "0", "n".repeat(400)];
const mailbox = (): string => pick(LOCALS) + below(1e6) + pick(["@example.com", "@a.example.co.uk", "@例え.jp"]);
const NAMES = ["", "Ann", "Lee, Ann", '"Lee, Ann"', '"Sales @ Acme, Inc."', '"x@y.com; z@w.com"', '"A \\"B\\""', "😀"];
/** One mailbox the way people and mail programs write it: bare or named, any case, spaces around it. */
const written = (box: string): string =>
  pick(["", " ", "\n"]) + pick([cased(box), `${pick(NAMES)} <${cased(box)}>`]) + pick(["", " "]);
/** The list file after a bad edit or a cut-off copy. */
const damaged = (s: string): string =>
  pick([s.slice(0, below(s.length)), s.replace("}\n]", "},\n]"), `{"all":${s}}`, "", "7", "[null]", '["a@b.c"]']);
/** Known to permit marketing mail, and all but Mailgun cold mail too; then the transactional-only ones and names pigeon does not know. */
const PERMITS = ["sendgrid", "ses", "aws ses", "amazon ses", "mailgun bulk"];
const OTHERS = ["postmark", "mailgun", "resend", "resend transactional", "ses transactional", "zeptomail", "", "用户"];
const spelled = (s: string): string =>
  pick(["", " "]) + cased(s.replaceAll(" ", pick([" ", "_", "-", "  "]))) + pick(["", "\n"]);
const twisted = (s: string): string => pick([s, s + ".com", s + "app", s.slice(0, -1), s.repeat(500)]);
const host = (): string => pick([":example.com", ":%{i}._spf.%{d}", ":_spf.google.com"]);
const cidr = (): string => pick(["", "/24", "//64", "/24//64"]);
/** One SPF term that costs a DNS lookup (RFC 7208 section 4.6.4), and one that is free. */
const term = (own: string): string =>
  pick(["include" + host(), "exists:%{i}._spf.%{d}", "a" + own + cidr(), "mx" + own + cidr(), "ptr" + own]);
const paid = (): string => pick(["", "+", "-", "~", "?"]) + cased(term(pick(["", host()])));
const free = (): string => cased(pick(["ip4:192.0.2.1/24", "ip6:2001:db8::/32", "x-note=hello"]));
/** exp= may stand once in a record, anywhere (RFC 7208 section 6). */
const once = (): string[] => pick([[], ["exp=mx.example.com"]]);
/** What stands between two tags of a DKIM or DMARC record. Only a semicolon ends a tag; dig may print it as "\\;". */
const gap = (ok: boolean): string => (ok ? pick([";", "; ", " ; ", "\\; "]) : pick([" ", "  ", ", "]));

/** The same mailbox as copied from a page, a PDF, a mail link or a bounce: other spellings that reach the same person. */
const HIDDEN = ["\u{200b}", "\u{feff}", "\u{200e}", "\u{2060}", "\u{ad}", "\u{fe0f}", "\u{34f}", "\u{3164}"];
/** Each usual character and the other forms that a word processor, a page or a mail link puts for it. */
const FORMS: Record<string, readonly string[]> = {
  "'": ["\u{2019}", "\u{2018}", "\u{b4}", "%27"],
  "-": ["\u{2011}", "\u{2013}", "\u{ff0d}"],
  "+": ["%2B", "\u{ff0b}"],
  é: ["%C3%A9"],
  fi: ["\u{fb01}"],
  a: ["\u{ff41}", "%61"],
};
const respelled = (local: string, host: string): string => {
  let l = pick([local, local.normalize("NFD")]);
  for (const [usual, others] of Object.entries(FORMS)) l = l.replace(usual, (c) => pick([c, pick(others)]));
  let s = l + "@" + pick([host, domainToASCII(host)]) + pick(["", "."]);
  for (let n = below(3); n > 0; n--) {
    const at = below(s.length + 1);
    if (!/%[\da-f]?$/i.test(s.slice(0, at))) s = s.slice(0, at) + pick(HIDDEN) + s.slice(at);
  }
  s = cased(pick(["", "mailto:", "mailto://"]) + s);
  return pick([s, `Ann <${s}>`]);
};
/** A few characters that are no letter, digit or accent: what can stand around an address in a page, a chat or a log. */
const marks = (): string => {
  const mark = (): string => {
    const c = String.fromCodePoint(below(pick([0x80, 0x3100, 0x20000])));
    return /[\p{L}\p{M}\p{N}\p{Cs}]/u.test(c) ? mark() : c;
  };
  return some(below(4), mark).join("");
};
const LABELS = ["", "", "email:", "Email=", "to=", "mailto:", "smtp:", "mailto:?to=", "\u{2709}"];
/** SPF terms a receiver cannot read, which fails SPF for every mail; then terms that let any server send. */
const UNREADABLE = ["ipv4:192.0.2.1", "ip4:192.0.2", "ip4:192.0.2.1/33", "ip6:192.0.2.1", "ip6:2001:db8::/129"];
const MISTYPED = ["include", "include:", "includes:_spf.example.com", "_spf.example.com", "all;", "-all.", "mx/33", "redirect="];
const ANYONE = ["all", "+all", "ip4:0.0.0.0/0", "+ip6:::/0", "a/0", "mx:example.com//0", "+a/24//0", "exists:example.com"];
const HALVES = ["ip4:0.0.0.0/1", "ip4:128.0.0.0/1", "ip6:2000::/3", "mx/7", "exists:%{d}"];
/** What a slip of the hand makes of a good term: a lost space, a comma, "=" for ":", a pasted link, an address for a name. */
const slipped = (): string => {
  const named = pick(["include:", "a:", "mx:", "ptr:", "redirect="]);
  const [good, other] = [named + pick(["example.com", "_spf.google.com", "%{d2}.example.com"]), term("")];
  const ends = ["~all", ";", ",", '"', "..", "~", "/33", "/", "," + other, ";" + other, "%", "\u{a0}" + other];
  const starts = ["https://", ":", ".", "@", " ", "*.", "=", "%{x}."];
  return pick([
    good + pick(ends),
    good.replace(named, named + pick(starts)),
    good.replace(/[:=]/, pick([";", "", ": "])),
    good.replace(/[:=]/, (c) => (c === ":" ? "=" : ":")),
    named + pick(["192.0.2.1", "localhost", "ops@example.com", "example..com", "example.com-"]),
    pick(["a/024", "mx//0128", "ip4:192.0.2.0/024", "ip4:192.0.2.01", "ip4=192.0.2.1", "ip4:192.0.2.1,192.0.2.2", "--all", "+-a"]),
  ]);
};
const VERSIONS = ["v=spf1;", "v=spf1,", "v=spf10", "v=spf", "v=spf1include:example.com", "v=spf1\tinclude:example.com", "spf1"];

beforeEach(() => void (state = 1));

describe("rules on generated inputs", () => {
  it("suppress never calls a suppressed address safe, and refuses a text that names several (PIT-05)", () => {
    for (let i = 0; i < RUNS; i++) {
      files.clear();
      const box = mailbox();
      const [add, same, other] = [written(box), written(box), written("x" + box)];
      holds(say("add", add), "suppressed", add);
      holds(say("check", same), "suppressed", same);
      holds(say("check", other), "not suppressed", other);
      const several = [box, ...some(1 + below(4), () => pick([box, mailbox()]))].map(written);
      const text = several.join(pick([", ", ",", "; ", "\n"]));
      holds(say(pick(["add", "check"]), text), "refused", text);
      for (const [path, list] of files) files.set(path, damaged(list));
      holds(say("check", box) === "not suppressed", false, [...files]);
    }
  });

  it("cold and marketing mail goes only through a provider known to permit it (O-02, SCN-05)", () => {
    for (let i = 0; i < RUNS; i++) {
      const permits = below(2) === 0;
      const [stream, name] = [pick(["cold", "marketing"]), pick(permits ? PERMITS : OTHERS)];
      const provider = spelled(permits ? name : twisted(name));
      const want = permits && !(stream === "cold" && name === "mailgun bulk");
      holds(checkStream(spelled(stream), provider).allowed, want, stream + " " + provider);
      holds(checkStream(spelled("transactional"), provider).allowed, true, provider);
    }
  });

  it("verify is ready only with at most ten SPF lookups and tags that end where they must (PIT-07, O-10)", () => {
    for (let i = 0; i < RUNS; i++) {
      const n = pick([below(13), below(13), 40]);
      const end = pick(["-all", "~all", "redirect=_spf.example.com"]);
      const lookups = n + (end.startsWith("redirect") ? 1 : 0);
      const terms = [...some(n, paid), ...some(below(5), free), ...once()].sort(() => below(3) - 1);
      const spf = ["v=spf1", ...terms, end].join(pick([" ", "  "]));
      holds(spfLookupCount(spf), lookups, spf);
      const ends = some(3, () => below(5) > 0);
      const [a, b, c] = ends.map(gap);
      const dmarc = `v=DMARC1${a}p=${pick(["none", "reject"])}${b}${pick(["sp=none", "rua=mailto:d@example.com"])}`;
      const bundle = { domain: "example.com", spf, dkim: { s1: `v=DKIM1; k=rsa${c}p=abc` }, dmarc };
      holds(judgeReadiness(bundle).ready, lookups <= 10 && ends.every(Boolean), bundle);
    }
  });

  it("suppress finds a mailbox under any spelling that reaches the same person (PIT-05)", () => {
    for (let i = 0; i < RUNS; i++) {
      files.clear();
      const [local, host] = [pick(["ann", "josé", "bob.lee", "o'brien", "mary-ann+fiona"]) + below(1e6), pick(["example.com", "例え.jp", "bücher.de"])];
      const [add, same, other] = [respelled(local, host), respelled(local, host), respelled("x" + local, host)];
      holds(say("add", add), "suppressed", add);
      holds(say("check", same), "suppressed", [add, same]);
      holds(say("check", other), "not suppressed", [add, other]);
    }
  });

  it("suppress never calls a suppressed address safe for the marks and labels around it (PIT-05)", () => {
    for (let i = 0; i < RUNS; i++) {
      files.clear();
      const box = mailbox();
      const found = (b: string): string => marks() + pick(LABELS) + pick(["", "%20"]) + b + marks();
      const [add, same, other] = [found(box), found(box), found("x" + box)];
      if (say("add", add) === "refused") say("add", box); // a text it cannot read is refused, never stored as if it could
      holds(say("check", same) === "not suppressed", false, [add, same]);
      holds(say("check", other) === "suppressed", false, [add, other]);
      holds(say("check", pick(["mary.", "mary-", "mary_", "mary+", "o'"]) + box), "not suppressed", [add, box]);
    }
  });

  it("suppress finds every address in a list that an older pigeon stored as one entry (PIT-05)", () => {
    for (let i = 0; i < RUNS; i++) {
      files.clear();
      const boxes = some(1 + below(4), mailbox);
      say("add", "someone@example.org"); // makes the file
      const address = boxes.map((b) => pick(["", "", "mailto:", "email:"]) + written(b)).join(pick([", ", ",", ";", "\n", " ", "|", "/", "\u{3001}"]));
      for (const path of files.keys()) files.set(path, JSON.stringify([{ address, reason: "complaint", at: "2026-06-21" }]));
      for (const box of boxes) holds(say("check", written(box)), "suppressed", [address, box]);
      holds(say("check", "x" + pick(boxes)), "not suppressed", address);
    }
  });

  it("verify is never ready on an SPF record that cannot be read, is not read to its end or lets any server send (PIT-07)", () => {
    const dkim = { s1: "v=DKIM1; p=abc" };
    for (let i = 0; i < RUNS; i++) {
      const good = [...some(below(4), paid), ...some(below(4), free), ...once()];
      const fault = pick(["none", "none", "none", "term", "term", "slip", "slip", "slip", "version", "late", "twice", "beside"]);
      const bad: string[] = fault === "term" ? [cased(pick([...UNREADABLE, ...MISTYPED, ...ANYONE, ...HALVES]))] : fault === "slip" ? [slipped()] : [];
      const redirects = ["redirect=a.example.com", "Redirect=b.example.com"];
      let end = [pick(["-all", "~all", "?all"]), ...some(below(2), () => "x-note=hello")];
      if (fault === "late") end = [...end, paid()];
      if (fault === "twice") end = redirects;
      if (fault === "beside") end = [pick(redirects), ...end].sort(() => below(3) - 1);
      if (bad[0]?.startsWith("redirect")) end = []; // beside "all" it would be skipped, whatever it holds
      const spf = [fault === "version" ? pick(VERSIONS) : "v=spf1", ...[...good, ...bad].sort(() => below(3) - 1), ...end].join(" ");
      const bundle = { domain: "example.com", spf, dkim, dmarc: "v=DMARC1; p=reject" };
      holds(judgeReadiness(bundle).ready, fault === "none", [fault, spf]);
    }
  });
});
