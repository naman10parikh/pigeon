/**
 * A list of addresses must be refused: stored as one entry it matches nobody, so every address in it
 * would still be mailed (PIT-05). node:fs is replaced with memory, so logs/ is never touched.
 */
import { beforeEach, describe, it, expect, vi } from "vitest";

const files = vi.hoisted(() => new Map<string, string>());

vi.mock("node:fs", () => {
  const fs = {
    existsSync: (p: string) => files.has(p),
    mkdirSync: () => undefined,
    rmdirSync: () => undefined,
    renameSync: (from: string, to: string) => {
      files.set(to, files.get(from) ?? "");
      files.delete(from);
    },
    copyFileSync: (from: string, to: string) => void files.set(to, files.get(from) ?? ""),
    readFileSync: (p: string) => files.get(p) ?? "",
    writeFileSync: (p: string, data: string) => void files.set(p, data),
    appendFileSync: () => undefined,
    readdirSync: (dir: string) => [...files.keys()].filter((p) => p.startsWith(dir + "/")).map((p) => p.slice(dir.length + 1)),
  };
  return { ...fs, default: fs };
});

import { runSuppress } from "../../src/commands/suppress.js";
import { computeSignature, runWebhookVerify } from "../../src/commands/webhook.js";

/** True when the check gives no answer: a failed result, or an error that asks for one address. */
const refuses = (text: string): boolean => {
  try {
    return !runSuppress("check", text, {}).ok;
  } catch (err) {
    return String(err).includes("exactly one");
  }
};

describe("suppress takes exactly one address", () => {
  beforeEach(() => files.clear());

  it("refuses a list or a value that is not an address, and stores nothing", () => {
    for (const bad of [
      "a@example.com,b@example.com",
      "a@example.com b@example.com",
      "A <a@example.com>, B <b@example.com>",
      "not-an-address",
      "",
    ]) {
      expect(runSuppress("add", bad, { reason: "complaint" }).ok).toBe(false);
      expect(runSuppress("check", bad, {}).ok).toBe(false);
    }
    expect(files.size).toBe(0);
  });

  it("still takes a bare address and a named one", () => {
    expect(runSuppress("add", " a@example.com ", {}).ok).toBe(true);
    expect(runSuppress("add", "Doe, Ann <ann@example.com>", {}).ok).toBe(true);
    expect(runSuppress("check", "ann@example.com", {}).data.suppressed).toBe(true);
  });

  it("refuses a bare address followed by a named one, which hid that the first is suppressed", () => {
    runSuppress("add", "ann@example.com", { reason: "complaint" });
    expect(() => runSuppress("check", "ann@example.com, Bob <bob@example.com>", {})).toThrow("exactly one");
    expect(() => runSuppress("add", "cat@example.com\nBob <bob@example.com>", {})).toThrow("exactly one");
  });

  it("takes a quoted company name that holds an @ and a comma", () => {
    expect(runSuppress("add", '"Sales @ Acme, Inc." <sales@example.com>', {}).data.address).toBe("sales@example.com");
  });

  it("does not call an address safe when the list was damaged by hand", () => {
    runSuppress("add", "ann@example.com", { reason: "complaint" });
    for (const [path, text] of files) files.set(path, text.replace("}\n]", "},\n]"));
    expect(() => runSuppress("check", "ann@example.com", {})).toThrow("could not be read");
  });

  it("does not call an address safe after an add started a new list beside a damaged one", () => {
    runSuppress("add", "ann@example.com", { reason: "complaint" });
    for (const [path, text] of files) files.set(path, text.replace("}\n]", "},\n]"));
    runSuppress("add", "bob@example.com", {});
    expect(runSuppress("check", "bob@example.com", {}).data.suppressed).toBe(true);
    expect(() => runSuppress("check", "ann@example.com", {})).toThrow("unreadable-");
    for (const path of [...files.keys()]) if (path.includes("unreadable-")) files.delete(path);
    expect(runSuppress("check", "cat@example.com", {}).data.suppressed).toBe(false);
  });

  it("does not suppress for a signed bounce that is only transient, such as a full mailbox", () => {
    const send = (bounce: unknown): unknown => {
      files.clear();
      const event = JSON.stringify({ type: "email.bounced", data: { to: ["ann@example.com"], bounce } });
      const res = runWebhookVerify("resend", event, { secret: "test", signature: computeSignature(event, "test") });
      expect(res.ok).toBe(true);
      return runSuppress("check", "ann@example.com", {}).data.suppressed;
    };
    expect(send({ type: "Transient", subType: "MailboxFull" })).toBe(false);
    for (const lasting of [{ type: "Permanent" }, { type: "Undetermined" }, { type: "hard" }, undefined, null]) {
      expect(send(lasting)).toBe(true);
    }
  });

  it("suppresses every recipient that a signed complaint names", () => {
    const event = JSON.stringify({ type: "email.complained", data: { to: ["ann@example.com", "bob@example.com"] } });
    runWebhookVerify("resend", event, { secret: "test", signature: computeSignature(event, "test") });
    expect(runSuppress("check", "ann@example.com", {}).data.suppressed).toBe(true);
    expect(runSuppress("check", "bob@example.com", {}).data.suppressed).toBe(true);
  });

  it("suppresses the other recipients of a signed complaint when it cannot read one, and says so", () => {
    const send = (to: unknown): unknown => {
      const event = JSON.stringify({ type: "email.complained", data: { to } });
      return runWebhookVerify("resend", event, { secret: "test", signature: computeSignature(event, "test") });
    };
    expect(() => send(["undisclosed-recipients:;", "ann@example.com"])).toThrow("undisclosed-recipients");
    expect(runSuppress("check", "ann@example.com", {}).data.suppressed).toBe(true);
    expect(() => send([])).toThrow("names no address");
  });

  it("finds an address with the marks of a page, a chat, a document or a log around it or in it", () => {
    runSuppress("add", "ann@example.com", { reason: "complaint" });
    runSuppress("add", "mary-ann.o'fiona@example.com", { reason: "complaint" });
    for (const pasted of [
      '"ann@example.com"',
      "\u{201e}ann@example.com\u{201c}",
      "(ann@example.com)",
      "`ann@example.com`",
      "_ann@example.com_",
      "\u{2022}ann@example.com",
      "ann@example.com\u{2026}",
      "ann@example.com?",
      "mailto://ann@example.com",
      "mailto:%20%61nn@example.com",
      "Email=ann@example.com",
      "\u{ff41}nn@example.com",
      "mary\u{2011}ann.o\u{2019}\u{fb01}ona@example.com",
    ]) {
      expect(runSuppress("check", pasted, {}).data.suppressed, pasted).toBe(true);
    }
    for (const other of ["mary.ann@example.com", "mary_ann@example.com", "o'ann@example.com", "ann@example.com.au", "ann@mail.example.com"]) {
      expect(runSuppress("check", other, {}).data.suppressed, other).toBe(false);
    }
  });

  it("refuses a text it cannot read to its end, or that names a second person", () => {
    runSuppress("add", "ann@example.com", { reason: "complaint" });
    for (const unread of [
      "email:ann@example.com",
      "ann@example.com's",
      "ann@example.com:25",
      '"ann"@example.com',
      "a**@example.com",
      "jos\u{fffd}@example.com",
      "mailto:bob@example.com?cc=ann@example.com",
      "mailto:bob@example.com?bcc=ann%40example.com",
      "ann@example.com Bob <bob@example.com>",
    ]) {
      expect(refuses(unread), unread).toBe(true);
    }
  });

  it("finds the people in an entry that an older pigeon stored as it was given", () => {
    const people = ["ann@example.com", "bob@example.com"];
    runSuppress("add", "someone@example.org", {}); // makes the file
    for (const [entry, whom] of [
      ["ann@example.com, bob@example.com", people],
      ["ann <ann@example.com>; bob <bob@example.com>", people],
      ["mailto:ann@example.com?subject=stop", ["ann@example.com"]],
      ["'bob@example.com'", ["bob@example.com"]],
      ["ann @example.com", []],
    ] as Array<[string, string[]]>) {
      for (const path of files.keys()) files.set(path, JSON.stringify([{ address: entry, reason: "complaint", at: "2026-06-21" }]));
      for (const person of people) expect(runSuppress("check", person, {}).data.suppressed, entry).toBe(whom.includes(person));
      expect(runSuppress("check", "zoe@example.net", {}).data.suppressed, entry).toBe(false);
    }
  });
});
