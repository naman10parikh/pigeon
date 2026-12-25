/** JSX writes className, not class: the Outlook button check must see both. */
import { describe, it, expect } from "vitest";
import { lintHtml } from "../../src/lib/render-hazards.js";

describe("lintHtml on a link button", () => {
  it("flags className=\"btn\" in JSX like class=\"btn\" in HTML", () => {
    for (const attr of ["class", "className"]) {
      const hazards = lintHtml(`<a href="https://acme.com" ${attr}="btn">Shop now</a>`);
      expect(hazards.map((h) => h.rule)).toContain("outlook-button-not-bulletproof");
    }
  });
});
