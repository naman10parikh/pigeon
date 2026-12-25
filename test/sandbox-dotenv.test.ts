/**
 * sandbox/boot.mjs reads E2B_API_KEY from .env. A quoted key must arrive without its quotes, and a template
 * placeholder must run the $0 local fallback, which never sends a real email. Runs a copy of the script in a temp
 * folder with a fake e2b package and a fake CLI, so there is no network and no paid call.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BOOT = fileURLToPath(new URL("../sandbox/boot.mjs", import.meta.url));
const TEMPLATE = fileURLToPath(new URL("../.env.example", import.meta.url));
const FAKE_KEY = "e2b_0123456789abcdef0123456789abcdef";
// Like the real CLI: a Resend key means a real send, which fails here; no key means a stub.
const FAKE_CLI = `if (process.env.RESEND_API_KEY) {
  console.error("REAL SEND TRIED");
  process.exit(1);
}
console.log(JSON.stringify({ accepted: true, id: "stub_1", idempotencyKey: "k", deduped: false }));
`;
let dir = "";

function put(path: string, content: string): void {
  const full = join(dir, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function boot(dotenv: string) {
  put(".env", dotenv + "\n");
  return spawnSync(process.execPath, [join(dir, "sandbox", "boot.mjs")], {
    encoding: "utf8",
    env: { ...process.env, E2B_API_KEY: "", RESEND_API_KEY: "" },
    timeout: 20_000,
  });
}

function expectLocalFallback(r: ReturnType<typeof boot>): void {
  expect(r.stderr).not.toContain("KEY[");
  expect(r.stderr).not.toContain("REAL SEND TRIED");
  expect(r.stdout).toContain("local-$0-fallback");
  expect(r.status).toBe(0);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pigeon-boot-"));
  put("sandbox/boot.mjs", readFileSync(BOOT, "utf8"));
  put("dist/cli.js", FAKE_CLI);
  put("node_modules/e2b/package.json", JSON.stringify({ name: "e2b", version: "0.0.0", type: "module", main: "index.js" }));
  put(
    "node_modules/e2b/index.js",
    "export const Sandbox = { create: async () => { throw new Error(`KEY[${process.env.E2B_API_KEY}]`); } };\n",
  );
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("sandbox/boot.mjs .env loader", () => {
  it.each([`"${FAKE_KEY}"`, `'${FAKE_KEY}'`, FAKE_KEY, `${FAKE_KEY} # my key`])(
    "passes the bare key on for %s",
    (value) => {
      expect(boot(`E2B_API_KEY=${value}`).stderr).toContain(`KEY[${FAKE_KEY}]`);
    },
    30_000,
  );

  it.each(["e2b_...", "e2b_xxxxxxxxxxxxxxxxxxxxxxxx", '"your-e2b-api-key"', "# get one from e2b.dev"])(
    "runs the local fallback for the placeholder %s",
    (value) => expectLocalFallback(boot(`E2B_API_KEY=${value}`)),
    30_000,
  );

  it("runs the local fallback for an unedited copy of .env.example", () => {
    expectLocalFallback(boot(readFileSync(TEMPLATE, "utf8")));
  }, 30_000);

  it("never sends a real email in the local fallback, even with a Resend key in .env", () => {
    expectLocalFallback(boot('RESEND_API_KEY="re_fake"'));
  }, 30_000);
});
