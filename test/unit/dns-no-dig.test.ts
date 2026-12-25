/** Without the dig program nothing was checked, so resolveLive must not report absent records. */
import { describe, it, expect, vi } from "vitest";
import { resolveLive } from "../../src/lib/dns.js";

let code = "ENOENT";

vi.mock("node:child_process", () => ({
  execFile: (_cmd: string, _args: string[], _opts: unknown, cb: (err: Error) => void) =>
    cb(Object.assign(new Error("spawn dig failed"), { code })),
}));

describe("resolveLive without dig", () => {
  it("throws when dig is not installed, and still treats another failure as absent", async () => {
    await expect(resolveLive("acme.com")).rejects.toThrow(/dig.*not installed/);
    code = "ETIMEDOUT";
    expect(await resolveLive("acme.com")).toEqual({
      domain: "acme.com",
      spf: null,
      dkim: {},
      dmarc: null,
    });
  });
});
