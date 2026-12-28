/** Whatever a note, a run or a golden task says, the cockpit shows it as text: it can add no tag and no attribute. */
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { expect, it } from "vitest";

let seed = 20261228;
const rnd = (n: number): number => (seed = (seed * 48271) % 2147483647) % n; // seeded, so a failure repeats
const PIECES = [
  "<img src=x onerror=alert(1)>", "<script>", "</script>", "<svg onload=alert(1)>", '" onclick="alert(1)', "' onclick='alert(1)",
  "</pre>", "<!--", "&lt;b&gt;", "&#39;", "&", "<", ">", '"', "'", "`", "${1}", "\n", " ", "a", "é", "👧", "\0", "\\",
];
const text = (): string => Array.from({ length: 1 + rnd(10) }, () => PIECES[rnd(PIECES.length)]).join("");
const CHARS: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

it("shows 1,200 generated texts as text in every view", async () => {
  const app = { innerHTML: "" };
  let rows: unknown;
  const page = createContext({
    document: { getElementById: () => app, querySelectorAll: () => [] },
    fetch: async () => ({ json: async () => rows }),
  });
  runInContext(readFileSync(new URL("../../src/cockpit/public/app.js", import.meta.url), "utf8"), page);
  const views: Record<string, () => Promise<void>> = runInContext("views", page);
  const OWN = /<\/?(?:div|h3|pre|p|span|code)(?: class="[a-z ]+")?>/g;

  for (let i = 0; i < 1200; i++) {
    const t = text();
    rows = [{ name: t, content: t, verb: t, outcome: t, ms: t, model: t, id: t, scn: t, symptom: t.slice(0, 80) }];
    for (const view of ["brain", "runs", "evals"]) {
      await views[view]!();
      const shown = app.innerHTML.replace(OWN, "");
      expect(shown, `${view}: ${JSON.stringify(t)}`).not.toMatch(/[<>"']/);
      expect(shown.replace(/&(?:amp|lt|gt|quot|#39);/g, (c) => CHARS[c]!)).toContain(t);
    }
  }
});
