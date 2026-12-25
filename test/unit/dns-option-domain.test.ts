/** A domain that dig would read as an option or a server must never reach dig. */
import { describe, it, expect, vi } from "vitest";
import { resolveLive } from "../../src/lib/dns.js";

const calls: string[][] = [];

vi.mock("node:child_process", () => ({
  execFile: (
    _cmd: string,
    args: string[],
    _opts: unknown,
    cb: (err: Error | null, out: { stdout: string }) => void,
  ) => {
    calls.push(args);
    cb(null, { stdout: "" });
  },
}));

describe("resolveLive domain argument", () => {
  it("refuses a value that starts with -, + or @ before it runs dig", async () => {
    for (const bad of ["-f/tmp/list.txt", "+trace", "@192.0.2.1"]) {
      await expect(resolveLive(bad)).rejects.toThrow(/not a domain name/);
    }
    expect(calls).toEqual([]);
  });
});
