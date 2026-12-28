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
});
