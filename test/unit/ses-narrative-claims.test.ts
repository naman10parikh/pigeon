/**
 * The SES answers are pasted into an AWS request, so they must not carry notes to the user. In the user's
 * own sender, pigeon does not auto-pause or check the suppression list, so the prerequisites must say so.
 */
import { describe, it, expect } from "vitest";
import { runSesNarrative } from "../../src/commands/ses-narrative.js";

describe("ses-narrative claims", () => {
  const data = runSesNarrative({ domain: "example.com" }).data as {
    prerequisites: string[];
    narrative: Record<string, string>;
  };

  it("keeps notes about pigeon and reviewers out of the answers", () => {
    for (const answer of Object.values(data.narrative)) expect(answer).not.toMatch(/pigeon|reviewers/i);
  });

  it("tells the user that auto-pause is theirs to build", () => {
    expect(data.prerequisites.join("\n")).toMatch(/auto-pause.*pigeon builds neither/);
  });
});
