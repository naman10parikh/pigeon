/**
 * Cross-provider suppression list (JTBD-4 / PIT-05). Consume bounce/complaint → suppress → NEVER
 * re-send. 0.3% complaint is the Gmail/Yahoo blocklist line (3 per 1,000). The list is the durable
 * record that a hard-bounced/complained address is never mailed again.
 *
 * Storage: a plain JSON file at logs/suppression.json (simple, committable, no DB — Karpathy
 * minimum-viable; a production deploy would back this with a per-tenant store, O-15).
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { renameSync, rmdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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

function norm(addr: string): string {
  // "Ann <ann@example.com>" and "ann@example.com" are the same mailbox.
  const bracketed = /<([^<>]+)>\s*$/.exec(addr);
  return (bracketed?.[1] ?? addr).trim().toLowerCase();
}

/** The one mailbox a text names. Throws on none or several: an answer about one would pass over the rest. */
function oneAddress(text: string): string {
  const a = norm(text);
  // norm() keeps only the last address of "a@x.com, Bob <b@x.com>", so look for a separator in the raw text too.
  // Inside a quoted name it separates nothing: "Sales @ Acme, Inc." <sales@acme.com> is one mailbox.
  const raw = text.replace(/"(?:\\.|[^"\\])*"/g, (name) => name.replace(/[,;\n]/g, " "));
  if (!/^[^@\s,;]+@[^@\s,;]+$/.test(a) || /@[^,;\n]*[,;\n][^@]*@/.test(raw)) {
    throw new Error(`give exactly one email address, got "${text}"`);
  }
  return a;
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
  const existing = entries.find((e) => norm(e.address) === a);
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
  return load().find((e) => norm(e.address) === a) ?? null;
}
