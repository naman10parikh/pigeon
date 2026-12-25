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
  };
  return { ...fs, default: fs };
});

import { runSuppress } from "../../src/commands/suppress.js";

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
});
