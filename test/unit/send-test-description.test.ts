/**
 * `pigeon send-test` sends for real when RESEND_API_KEY is set, so its help text must say so and must
 * not promise a provider test mode.
 */
import { describe, it, expect } from "vitest";
import { Command } from "commander";
import { registerSendTest } from "../../src/commands/send-test.js";

describe("send-test help text", () => {
  it("says a send with a key is real and never claims a test mode", () => {
    const program = new Command();
    registerSendTest(program);
    const description = program.commands.find((c) => c.name() === "send-test")?.description() ?? "";
    expect(description).toMatch(/real send/);
    expect(description).toMatch(/RESEND_API_KEY/);
    expect(description).not.toMatch(/test mode/i);
  });
});
