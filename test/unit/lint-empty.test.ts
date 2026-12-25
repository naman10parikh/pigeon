/** An empty template was never linted, so `pigeon lint` must fail instead of calling it clean. */
import { describe, it, expect } from "vitest";
import { lintSource } from "../../src/commands/lint.js";

describe("lint with nothing to lint", () => {
  it("fails on an empty or blank source", () => {
    for (const source of ["", "  \n"]) {
      const res = lintSource(source);
      expect(res.ok).toBe(false);
      expect(res.data).toMatchObject({ error: expect.stringMatching(/empty/) });
    }
  });

  it("still passes clean HTML", () => {
    expect(lintSource('<table><tr><td style="color:#111">hello</td></tr></table>').ok).toBe(true);
  });
});
