/** A target the planner cannot read must be an error, never a plan for the 100,000 default (SCN-11). */
import { describe, it, expect, vi } from "vitest";

vi.mock("../../src/lib/log.js", () => ({ logRun: vi.fn() }));

import { runWarmupPlan } from "../../src/commands/warmup.js";

describe("warmup plan target", () => {
  it("reads a number written with commas", () => {
    const res = runWarmupPlan({ target: "50,000" });
    expect(res.ok).toBe(true);
    expect(res.data.targetVolume).toBe(50000);
  });

  it("refuses a target that is not a whole number above 0", () => {
    for (const target of ["20k", "-5", "0", ""]) {
      expect(runWarmupPlan({ target }).ok).toBe(false);
    }
  });

  it("keeps the default when no target is given", () => {
    expect(runWarmupPlan({}).data.targetVolume).toBe(100000);
  });
});
