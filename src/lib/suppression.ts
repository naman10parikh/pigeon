/**
 * Cross-provider suppression list (JTBD-4 / PIT-05). Consume bounce/complaint → suppress → NEVER
 * re-send. 0.3% complaint is the Gmail/Yahoo blocklist line (3 per 1,000). The list is the durable
 * record that a hard-bounced/complained address is never mailed again.
 *
 * Storage: a plain JSON file at logs/suppression.json (simple, committable, no DB — Karpathy
 * minimum-viable; a production deploy would back this with a per-tenant store, O-15).
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readdirSync, renameSync, rmdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { domainToASCII, fileURLToPath } from "node:url";

export interface SuppressionEntry {
  address: string;
  reason: "hard-bounce" | "complaint" | "manual";
  at: string;
}

function listPath(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, "..", "..", "logs", "suppression.json");
}

function load(): SuppressionEntry[] {
  const p = listPath();
  if (!existsSync(p)) return [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(p, "utf8"));
    return Array.isArray(parsed) ? (parsed as SuppressionEntry[]) : [];
  } catch {
    return []; // corrupt list → an add starts a new one (a check never gets here)
  }
}

/** False when the file is there but is not a JSON list. */
function listIsReadable(): boolean {
  const p = listPath();
  if (!existsSync(p)) return true;
  try {
    return Array.isArray(JSON.parse(readFileSync(p, "utf8")));
  } catch {
    return false; // not JSON
  }
}

/** An add rewrites the file, so first keep a copy of a list load() could not read: its addresses must not be lost. */
function keepUnreadableList(): void {
  if (listIsReadable()) return;
  const p = listPath();
  const kept = `${p}.unreadable-${Date.now()}`;
  copyFileSync(p, kept);
  process.stderr.write(`pigeon: the suppression list could not be read; the old file is kept at ${kept}\n`);
}

/** A list that an add set aside because it could not be read. Its addresses are missing from the new list. */
function setAsideList(): string | undefined {
  const p = listPath();
  if (!existsSync(p)) return undefined;
  const name = readdirSync(dirname(p)).find((f) => f.startsWith(`${basename(p)}.unreadable-`));
  return name && join(dirname(p), name);
}

function save(entries: SuppressionEntry[]): void {
  const p = listPath();
  mkdirSync(dirname(p), { recursive: true });
  // Write beside the list, then swap it in, so a reader never sees half a file.
  const next = `${p}.next`;
  writeFileSync(next, JSON.stringify(entries, null, 2) + "\n");
  renameSync(next, p);
}

/** Run one read-change-write of the list at a time, across processes (mkdir is the lock). */
function withListLock<T>(change: () => T): T {
  const lock = `${listPath()}.lock`;
  mkdirSync(dirname(lock), { recursive: true });
  const giveUpAt = Date.now() + 10_000;
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      if (Date.now() > giveUpAt) {
        throw new Error(`the suppression list is locked, nothing was added; if no other pigeon is running, delete ${lock}`);
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
  try {
    return change();
  } finally {
    rmdirSync(lock);
  }
}

/** A text with one form for each letter and mark, and without the characters nobody sees. */
function plain(text: string): string {
  return text
    .replace(/(?:%[\da-f]{2})+/gi, unescaped) // a mail link holds "+" as "%2B"
    .replace(/[\p{Cf}\p{DI}]/gu, "")
    .replace(/[‘’´`]/g, "'") // a word processor curves it
    .replace(/[^\p{So}\p{Sc}]+/gu, (part) => part.normalize("NFKC")) // a PDF holds "ﬁ" as one letter; "™" is no letter
    .replace(/\p{Pd}/gu, "-")
    .toLowerCase();
}

function unescaped(codes: string): string {
  try {
    return decodeURIComponent(codes);
  } catch {
    return codes; // no text in these codes, as in "50%ff"
  }
}

function norm(addr: string): string {
  // "Ann <ann@example.com>" and "ann@example.com" are the same mailbox.
  const seen = plain(addr);
  const bracketed = /<([^<>]+)>\s*$/.exec(seen);
  const text = (bracketed?.[1] ?? seen).trim();
  // A copied mail link starts with "mailto:" and can go on with "?subject=…". One that names a second person is not cut.
  const link = /^mailto:\/*([^?]*)(?:\?[^@]*)?$/.exec(text)?.[1] ?? text;
  // Quotes, brackets and bullets before a pasted address are not part of it, and a domain ends in a letter or a digit.
  return (/^.*[\p{L}\p{N}]\p{M}*/su.exec(link)?.[0] ?? "").replace(/^[\s\p{Ps}\p{Pi}\p{Pf}"'<*•]+/u, "");
}

/** What two spellings of one mailbox share: "ann@bücher.de", "ann@xn--bcher-kva.de" and "ann@bücher.de." are one. */
function mailboxKey(addr: string): string {
  const a = norm(addr);
  const at = a.lastIndexOf("@") + 1;
  const host = a.slice(at);
  return a.slice(0, at) + (domainToASCII(host) || host);
}

/** The one mailbox a text names. Throws on none or several: an answer about one would pass over the rest. */
function oneAddress(text: string): string {
  const a = norm(text);
  const key = mailboxKey(a);
  // What is no plain address by now, such as "email:ann@example.com" or a masked "a**@example.com", is refused: the check
  // must not call an address safe to mail that it could not read.
  const mailbox =
    /^[^\s@,;:"\\<>*•\u{fffd}\p{Cc}\p{Ps}\p{Pe}\p{Pi}\p{Pf}]+@(?:\w(?:[\w-]*[a-z\d])?\.)*[a-z\d](?:[a-z\d-]*[a-z\d])?$/u;
  // norm() keeps only the last address of "a@x.com, Bob <b@x.com>", so look for a separator in the raw text too.
  // Inside a quoted name it separates nothing: "Sales @ Acme, Inc." <sales@acme.com> is one mailbox.
  const quoted = /"(?:\\.|[^"\\])*"/g;
  const raw = text.replace(quoted, (name) => name.replace(/[,;\n]/g, " "));
  // "a@x.com Bob <b@x.com>" lost its separator. A name that is the address itself is fine.
  const words = plain(text.replace(quoted, " ")).split(/[\s,;<>]+/).filter((word) => /^[^@]+@[^@]+\.[^@]+$/.test(word));
  if (!mailbox.test(key) || /@[^,;\n]*[,;\n][^@]*@/.test(raw) || words.some((word) => mailboxKey(word) !== key)) {
    throw new Error(`give exactly one email address, got "${text}"`);
  }
  return a;
}

/**
 * The mailboxes a text can mean. "email=ann@x.com" and "_ann@x.com" can be addresses of their own, or ann@x.com with a
 * label or a mark before it. "mary.ann@x.com" and "r&d@x.com" are only themselves.
 */
function readings(text: string): string[] {
  const key = mailboxKey(text);
  const at = key.lastIndexOf("@");
  const local = key.slice(0, at);
  const inner = local.replace(/^.*[^\p{L}\p{M}\p{N}\p{So}'&+._-]/su, "").replace(/^[^\p{L}\p{N}]+/u, "");
  return inner && inner !== local ? [key, inner + key.slice(at)] : [key];
}

/** The mailboxes an entry stands for. An older pigeon stored what it was given, also a whole list in one entry. */
function standsFor(address: string): string[] {
  const pieces = plain(address).split(/(?:(?!['&+.@_-])[\s\p{P}<=>|])+/u);
  return [address, ...pieces.filter((piece) => /[^@]@/.test(piece))].flatMap(readings);
}

/** Add an address to the suppression list (idempotent on the address). Returns the entry. */
export function suppressAdd(
  address: string,
  reason: SuppressionEntry["reason"] = "manual",
): SuppressionEntry {
  return withListLock(() => addEntry(address, reason));
}

function addEntry(
  address: string,
  reason: SuppressionEntry["reason"] = "manual",
): SuppressionEntry {
  const a = oneAddress(address);
  keepUnreadableList();
  const entries = load();
  const existing = entries.find((e) => mailboxKey(e.address) === mailboxKey(a));
  if (existing) return existing;
  const entry: SuppressionEntry = { address: a, reason, at: new Date().toISOString() };
  entries.push(entry);
  save(entries);
  return entry;
}

/** Is this address suppressed? (the never-resend gate.) */
export function isSuppressed(address: string): boolean {
  return suppressCheck(address) !== null;
}

/** Look up a suppression entry (or null). */
export function suppressCheck(address: string): SuppressionEntry | null {
  const a = oneAddress(address);
  // Read as empty, a damaged list would call every bounced or complaining address safe to mail.
  if (!listIsReadable()) throw new Error(`cannot check "${address}": the list at ${listPath()} could not be read`);
  const asked = readings(a);
  const entry = load().find((e) => standsFor(e.address).some((mailbox) => asked.includes(mailbox)));
  const aside = entry ? undefined : setAsideList();
  if (aside) {
    throw new Error(
      `cannot check "${address}": ${aside} is an older list that could not be read; move its addresses into ${listPath()}, then delete it`,
    );
  }
  return entry ?? null;
}
