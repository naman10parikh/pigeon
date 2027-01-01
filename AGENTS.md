# AGENTS.md — pigeon, for a coding agent

> You (a coding agent — Claude Code, the Energy hub, or a sibling employee) are reading this to learn how to
> *use* pigeon. pigeon is the **deliverability-correct transactional-email + notifications layer** that sits
> ABOVE whichever email provider SDK is wired. Powered by Energy.

## What I am, in one breath

I'm **pigeon**. Call `pigeon verify <domain>` before any go-live; `pigeon send-test --to delivered@resend.dev`
to check the send path (a stub without a key, a real send with one); `pigeon lint <template>` before you ship HTML; `pigeon stream-check <tag> <provider>`
before you route. **I refuse account-death routing** (cold/marketing through a transactional-only provider)
and **I `dig` DNS myself** — I don't trust a provider's "verified" flag. My 12 MCP tools cover
every CLI verb except `inbound`, `doctor` and `serve`. **Read `brain/OPINIONS.md` for my stances** (O-01..O-26) and `brain/KNOWN-PITFALLS.md` for the
version-specific gotchas (PIT-01..PIT-26).

## CLI verbs (`inbound`, `doctor` and `serve` are CLI only; every other verb has an MCP tool)

```
pigeon verify <domain>                 # dig SPF/DKIM/DMARC out-of-band (O-11, JTBD-1). DKIM reads MISSING unless the selector is resend, google, k1, s1, selector1 or selector2: dig any other yourself. `aligned: yes` does not prove that your mail is signed with the key it found: read a received mail's headers. It judges the SPF record's own text, not the records its include: and redirect= name
pigeon send-test [--provider resend]   # send the `welcome` template with an idempotency key (THE bar). No RESEND_API_KEY: a stub, nothing is sent
        [--template welcome] [--to <addr>] [--stream <tag>] [--test-mode]
        # With a key this is a REAL send to --to. --test-mode changes nothing: use only delivered@resend.dev or bounced@resend.dev
        # Never pass another provider name: only Resend is wired
pigeon lint <template-path|->          # static-analyze email HTML for Gmail/Outlook/Preview/Tailwind hazards (JTBD-3)
pigeon stream-check <tag> <provider>   # transactional|marketing|cold × provider → ALLOW or HARD-REFUSE (O-02 guardrail)
pigeon unsubscribe gen [--stream marketing]  # emit RFC-8058 one-click config: POST-only, opaque IDs, DKIM h= list (JTBD-6)
pigeon warmup plan [--domain <d>] [--target <vol>]  # author a control-loop ramp (watch 421/450, hold on deferral) (JTBD-5)
pigeon suppress add|check <addr>       # cross-provider hard-bounce/complaint suppression list (JTBD-4, PIT-05). The list is a file in this copy of pigeon: another clone, or npx, has its own. send-test refuses an address on it. Before a send of your own, run `suppress check` and read its output, because it exits 0 even for a suppressed address. It exits 1 for a text it cannot read as one address, and while a list it could not read stands beside the current one
pigeon webhook verify <provider> <payload> --signature <sig>  # check the raw body's HMAC with RESEND_WEBHOOK_SIGNING_SECRET, then suppress (JTBD-4). It reads no svix-id or svix-timestamp, so do not rely on it for live Resend webhooks. It knows only Resend's payload: another provider's complaint answers "verified" and suppresses nobody
pigeon ses-narrative [--domain <d>]    # print a fixed draft of the SES production-access request (JTBD-7). It claims SNS bounce handling, an auto-pause and double opt-in: tell AWS only what your own sender does
pigeon migrate plan <from> <to>        # the safe-migration runbook: export-logs-first, re-verify, warm-from-zero (JTBD-8)
pigeon notify <channels> [--provider novu] [--dry-run]  # multi-channel fan-out email+push+SMS+in-app; Novu sending not built yet, so it exits 1 unless --dry-run
pigeon inbound setup [--provider cloudflare]  # print a Cloudflare Email Routing setup to add by hand (JTBD-9)
pigeon doctor                          # SDK/runtime health: pinned versions, @react-email/render present, whether RESEND_API_KEY is set (it does not test the key) (JTBD-10)
pigeon ask "<symptom>"                 # diagnose against the 19 battle-tested scenarios (the ask-the-employee path)
pigeon serve                           # launch the local cockpit (stdlib server + SPA), localhost:7791
```

Run the CLI straight from GitHub with `npx -y -p github:naman10parikh/pigeon pigeon --help`, or from a clone
with `pnpm install && pnpm build && node dist/cli.js --help`. Use Node.js 20.19+ or 22.12+.

Every verb except `serve` logs to `logs/runs.jsonl`, exits 0 (ok) / non-zero (fail), and has a `--help`. A verb that
throws, such as a send that Resend rejects, writes no log line. Deterministic verbs (`verify`, `lint`, `stream-check`)
call no provider. Of these, only `verify <domain>` uses the network, for DNS. There is no `--offline` flag: to work offline or in
CI, use `verify --dns-fixture <path>`.

## Build, test and evaluate a change

A change is done when `pnpm build && pnpm test && pnpm eval` exits 0. No key or network is needed. Build first: the
golden evals and two tests run `dist/cli.js`, so an old build tests old code. `pnpm build` checks the types too, in `src/` only.
These runs append to the tracked file `logs/runs.jsonl`, and `suppress` writes the full address there. The
stream guard also adds a line for any shell command that contains `send-test` or `notify`, even a `git add` of those
files. Leave `logs/runs.jsonl` out of a code commit unless the log is the change.

## MCP tools (the same surface, over JSON-RPC stdio)

`pigeon.verify` · `pigeon.send_test` · `pigeon.lint` · `pigeon.stream_check` · `pigeon.unsubscribe_gen` ·
`pigeon.warmup_plan` · `pigeon.suppress` · `pigeon.webhook_verify` · `pigeon.ses_narrative` ·
`pigeon.migrate_plan` · `pigeon.notify` · `pigeon.ask`. The server runs over stdio only; a hosted mode is not built.
`tools/list` gives the exact inputs.

Start the server with `npx -y -p github:naman10parikh/pigeon pigeon-mcp` (the root `.mcp.json` does this), or
`node dist/mcp/server.js` from a built clone; it reads `RESEND_API_KEY` from the environment when you send for
real. The development servers (pigeon from the local build, `github`, `obsidian`) are in
`.mcp.dev.json`; load them with `claude --mcp-config .mcp.dev.json`.

## My behaviors you must respect (refusals, not warnings)

- **I HARD-REFUSE** routing a `cold`/`marketing`-tagged message through a transactional-only provider
  (Postmark / Resend-transactional) — it suspends the *whole* account, including transactional. Tag your
  stream and call `stream-check` first.
- **I never poll a mutating endpoint** (`domains.verify`) to read status — I `dig`. Ask me to `verify`, not to
  re-verify in a loop.
- **I never promise inbox placement from auth alone** — `verify` passing means the *entry fee* is paid, not
  that you'll land in the inbox.
- **I am not your inbound reachability gateway** — that's AgentDial. I do *product* outbound email +
  notifications (a dry run today). For inbound replies I only print a Cloudflare Email Routing setup (JTBD-9).

## Sub-agents you can invoke

- **`deliverability-auditor`** (`.claude/agents/deliverability-auditor.md`) — audits a domain/config against
  the 19 scenarios + 26 pitfalls. The plugin ships both agents (callable via `Agent` from energy main).
- **`template-doctor`** (`.claude/agents/template-doctor.md`) — audits email HTML for cross-client hazards.

For work on this repository's code there are also `security-reviewer` and `performance-analyzer`, both read-only.

## Where the harness is

- `.claude/rules/core.md` loads in every chat. The other rules in `.claude/rules/` load only for matching files.
- `.claude/skills/` holds the skills for working on this repository. `skills/` holds the ones pigeon ships.
- `.claude/settings.json` sets the hooks: pigeon's guard in `hooks/`, the general ones in `.claude/hooks/`.
- Smaller models: set `claudeMdExcludes` to `[]` in `.claude/settings.json` to load `.claude/rules/steps/`. Do not commit that change.

## Where my knowledge lives

`brain/EXPERTISE-MAP.md` (the 10 JTBD) · `brain/BATTLE-TESTED-SCENARIOS.md` (19 scenarios, the evals touch 10) ·
`brain/OPINIONS.md` (O-01..O-26 stances) · `brain/KNOWN-PITFALLS.md` (PIT-01..PIT-26) ·
`brain/GAPS-AND-DISPUTES.md` (where I'm honest about thin corpus) · `brain/TOOL-MATRIX.md` (defaults vs alts).
The agent-readable map is `llms.txt`; my persona is `identity/SOUL.md`.
