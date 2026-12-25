/**
 * `pigeon serve` reads its web page from src/cockpit/public (tsc copies no static files), so the
 * package must ship that folder or an installed cockpit answers 404.
 */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";

describe("the packed files", () => {
  it("include the cockpit page and script", () => {
    const r = spawnSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('"src/cockpit/public/index.html"');
    expect(r.stdout).toContain('"src/cockpit/public/app.js"');
  }, 30_000);
});
