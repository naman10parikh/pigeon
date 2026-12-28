/** The cockpit serves private logs, so it must answer only to its local names, and only to its own page. */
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

function status(host: string, path = "/api/runs", headers: Record<string, string> = {}, method = "GET"): Promise<number | undefined> {
  const { port } = server.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    request({ host: "127.0.0.1", port, method, path, headers: { Host: `${host}:${port}`, ...headers } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on("error", reject).end();
  });
}

describe("cockpit host check", () => {
  it("refuses a foreign host name and serves the local ones", async () => {
    expect(await status("evil.example")).toBe(403);
    expect(await status("evil.example", "/")).toBe(403);
    expect(await status("localhost")).toBe(200);
    expect(await status("127.0.0.1")).toBe(200);
    expect(await status("[::1]")).toBe(200);
  });

  it("refuses what another site's page sends, and still opens from a link there", async () => {
    const foreign: Record<string, string>[] = [
      { Origin: "https://evil.example" },
      { Origin: "null" },
      { Origin: "http://localhost:3000" }, // a page on another port of this Mac
      { "Sec-Fetch-Site": "cross-site" },
      { "Sec-Fetch-Site": "same-site" },
    ];
    for (const headers of foreign) {
      expect(await status("localhost", "/api/runs", headers), JSON.stringify(headers)).toBe(403);
      expect(await status("localhost", "/api/ask", headers, "POST"), JSON.stringify(headers)).toBe(403);
      expect(await status("localhost", "/", headers), JSON.stringify(headers)).toBe(200);
    }
    const { port } = server.address() as AddressInfo;
    const own = { Origin: `http://localhost:${port}`, "Sec-Fetch-Site": "same-origin" };
    expect(await status("localhost", "/api/runs", own)).toBe(200);
    expect(await status("localhost", "/api/ask", own, "POST")).toBe(400); // let in, but without a symptom
  });

  it("answers an address it cannot read or serve, and keeps running", async () => {
    expect(await status("localhost", "//")).toBe(400);
    expect(await status("localhost", "http://[")).toBe(400);
    expect(await status("localhost", "/.//")).toBe(404); // the folder itself
    expect(await status("localhost", `/${"a".repeat(5000)}`)).toBe(404);
    expect(await status("localhost")).toBe(200);
  });
});
