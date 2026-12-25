/**
 * Two v=spf1 records on one domain are an SPF permerror for all its mail (RFC 7208 section 4.5), so the
 * inbound runbook must say to merge its include into a record that is already there.
 */
import { describe, it, expect } from "vitest";
import { runInboundSetup } from "../../src/commands/inbound.js";

describe("inbound setup SPF record", () => {
  it("warns against adding a second v=spf1 record, in the text and in the JSON", () => {
    const res = runInboundSetup({ domain: "example.com" });
    const warning = /only ONE v=spf1 record.*add include:_spf\.mx\.cloudflare\.net to that record/;
    expect((res.lines ?? []).join("\n")).toMatch(warning);
    expect((res.data.caveats as string[]).join("\n")).toMatch(warning);
  });
});
