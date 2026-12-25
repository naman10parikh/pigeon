/** The shipped welcome template must pass pigeon's own linter with no hazards. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lintHtml } from "../../src/lib/render-hazards.js";

describe("welcome template", () => {
  const source = readFileSync(join(process.cwd(), "src", "templates", "welcome.tsx"), "utf8");

  it("lints clean", () => {
    expect(lintHtml(source)).toEqual([]);
  });

  it("is still caught when its real Preview is emptied", () => {
    const emptied = source.replace(/<Preview>[^<]*<\/Preview>/, "<Preview></Preview>");
    expect(lintHtml(emptied).map((h) => h.rule)).toContain("preview-blank-risk");
  });
});
