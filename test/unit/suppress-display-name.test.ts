/**
 * A display name must not hide a suppressed address: "Ann <ann@example.com>" and "ann@example.com"
 * are one mailbox (PIT-05). node:fs is replaced with memory, so logs/ is never touched.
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
    readdirSync: () => [],
    appendFileSync: () => undefined,
  };
  return { ...fs, default: fs };
});

import { runSuppress } from "../../src/commands/suppress.js";

describe("suppress matches an address with or without a display name", () => {
  beforeEach(() => files.clear());

  it("finds the bare address after it was added with a name", () => {
    runSuppress("add", "Ann <Ann@example.com>", { reason: "complaint" });
    expect(runSuppress("check", "ann@example.com", {}).data.suppressed).toBe(true);
  });

  it("finds the named form after the bare address was added", () => {
    runSuppress("add", "ann@example.com", { reason: "hard-bounce" });
    expect(runSuppress("check", "Ann <ann@example.com>", {}).data.suppressed).toBe(true);
    expect(runSuppress("check", "Bob <bob@example.com>", {}).data.suppressed).toBe(false);
  });
});
