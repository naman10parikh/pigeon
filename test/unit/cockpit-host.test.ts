/** The cockpit serves private logs, so it must answer only to its local names. */
import { once } from "node:events";
import { request } from "node:http";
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

function status(host: string): Promise<number | undefined> {
  const { port } = server.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    request({ host: "127.0.0.1", port, path: "/api/runs", headers: { Host: `${host}:${port}` } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on("error", reject).end();
  });
}

describe("cockpit host check", () => {
  it("refuses a foreign host name and serves the local ones", async () => {
    expect(await status("evil.example")).toBe(403);
    expect(await status("localhost")).toBe(200);
    expect(await status("127.0.0.1")).toBe(200);
  });
});
