/** The cockpit's Ask box must take any text a person pastes, and refuse a body that is not text. */
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startCockpit } from "../../src/cockpit/server.js";

let server: ReturnType<typeof startCockpit>;
beforeAll(async () => {
  server = startCockpit(0);
  await once(server, "listening");
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

function ask(symptom: unknown): Promise<Response> {
  const { port } = server.address() as AddressInfo;
  return fetch(`http://127.0.0.1:${port}/api/ask`, { method: "POST", body: JSON.stringify({ symptom }) });
}

describe("cockpit ask", () => {
  it("diagnoses a symptom that starts with a dash", async () => {
    const res = await ask("- password reset emails land in spam");
    const { answer } = (await res.json()) as { answer: string };
    expect(answer).toMatch(/^matched: SCN-/);
  });

  it("refuses a symptom that is not text", async () => {
    expect((await ask(5)).status).toBe(400);
  });
});
