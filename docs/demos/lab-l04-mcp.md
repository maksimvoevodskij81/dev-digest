<!-- generated from: docs/demos/lab-l03-subagents.md, .claude/skills/demo-video/references/scenario-template.md, .claude/skills/demo-video/references/steps.md, docs/lab4/hw4-blast-radius.md, docs/plans/blast-radius.md (T8), client/messages/en/blast.json, .mcp.json, mcp-server/src/tools | 2026-12-08 -->
# Demo: Lab 4 + Homework 4 — devdigest-mcp and Blast Radius (DevDigest)

Scenario for the `demo-video` skill (`/demo-video docs/demos/lab-l04-mcp.md`). Each `## Video N`
becomes `demo/lab-l04-mcp/0N-<name>.mp4` (git-ignored). `Caption:` lines appear on screen.
Steps marked **(changes data)** change the dev DB. `**Status:**` lines are written by `scripts/mark.mjs`.

- **Video 1 is the required homework demo (1–3 min)** — it follows the homework's «Як перевірити»
  (`docs/lab4/hw4-blast-radius.md`) steps 1–5 and the closing sentence (step 7). Homework steps 3
  and 4 are filmed as one flow: the caller link is opened on GitHub, which shows both that the
  line is the right one and that it calls the function.
- **Video 2 is recorded in the terminal with VHS, not agent-browser.** It covers homework step 6
  (Claude Code + `devdigest-mcp`) and the lab scenario (Security Reviewer through MCP). The
  `demo-video` skill does not record it; run the tape in the section below by hand.

Common setup: stack running (web http://localhost:3000, API http://localhost:3001), 1440×900,
dark theme. Repo `maksimvoevodskij81/dev-digest` (id `b76d5ae5-563f-4f15-9ab9-3090bad9785a`).
Main test PR #10 "fix(settings): skip null setting rows in rowsToSettings"
(`/repos/b76d5ae5-563f-4f15-9ab9-3090bad9785a/pulls/10`). Its Blast radius block shows:
2 symbols, 2 callers, 3 endpoints, 0 crons; symbol `rowsToSettings`; callers
`server/src/modules/settings/feature-models.ts:55` (getFeatureModelOverride) and
`server/src/modules/settings/routes.ts:65` (settingsRoutes); endpoints `GET /settings`,
`GET /settings/secrets-status`, `PUT /settings`.

---

## Video 1 — Blast radius in the UI: what else can this diff touch?

**Status:** ✅ recorded 2026-12-08 · [01-blast-radius-ui.mp4](../../demo/lab-l04-mcp/01-blast-radius-ui.mp4) · 65 s

**Preconditions:** repo `maksimvoevodskij81/dev-digest` synced and its index `full`
(`curl http://localhost:3001/repos/b76d5ae5-563f-4f15-9ab9-3090bad9785a/index-state` returns
`status: full`); PR #10 synced. For the empty state: PR #2 of the same repo (`pullsRoutes`
changed, 0 callers). For the incomplete-index state: `maksimvoevodskij81/InvoiceFlow` PR #1
(repo id `741cf8ed-71f5-4b04-b366-91759bd44a7d`), a .NET repo where the TS indexer finds no
files, so the map is `degraded` with reason `index_partial`. The caller links open
`https://github.com/maksimvoevodskij81/dev-digest/blob/c6ffdef9d492a2989b9be959cb035e4bacdc4d22/<file>#L<line>` in a new tab.
**Changes data:** nothing. The GitHub tabs are read-only. **Do not click Resync** on the
InvoiceFlow note.

1. Open `/repos/b76d5ae5-563f-4f15-9ab9-3090bad9785a/pulls/10`. The Overview tab is the default.
   Caption: PR #10 changes rowsToSettings. What else in the repo can this change touch?
2. Scroll to the **Blast radius** card. Hold on the summary row: 2 symbols, 2 callers, 3 endpoints, 0 cron/jobs.
   Caption: One line of totals: symbols changed, callers, endpoints and cron jobs affected
3. Hold on the `rowsToSettings` symbol, its two callers `feature-models.ts:55` and `routes.ts:65`, and the endpoint chips `GET /settings`, `GET /settings/secrets-status`, `PUT /settings`.
   Caption: Under the symbol: who calls it as file:line, and the HTTP endpoints that depend on it
4. Click the caller link `server/src/modules/settings/routes.ts:65`. A new GitHub tab opens on that line. Hold on the highlighted line `rowsToSettings(rows)`.
   Caption: The link opens the exact line on GitHub — a real call to rowsToSettings
5. Close the tab. Click the caller link `server/src/modules/settings/feature-models.ts:55`. Hold on the highlighted line `rowsToSettings(rows)`.
   Caption: Second caller: also calls the changed function, not one of its dependencies
6. Close the tab. Open `/repos/b76d5ae5-563f-4f15-9ab9-3090bad9785a/pulls/2`. Hold on the Blast radius card: "1 changed symbol(s), no downstream callers found." (`pullsRoutes`).
   Caption: No callers? A clear message instead of an empty box
7. Open `/repos/741cf8ed-71f5-4b04-b366-91759bd44a7d/pulls/1`. Hold on the **Index incomplete** note, the reason text ("The index covers only part of the repository, so callers may be missing.") and the **Resync** button. Do not click it.
   Caption: Incomplete index: a separate note with the reason — never a silent empty map
8. Open `/repos/b76d5ae5-563f-4f15-9ab9-3090bad9785a/pulls/10` again and hold on the Blast radius card.
   Caption: No model call, no re-parsing: the map reads the repo-intel index built when the repo was cloned

## Video 2 — Claude Code + devdigest-mcp: same map, no UI

**Status:** ✅ recorded 2026-12-08 · [02-claude-mcp.mp4](../../demo/lab-l04-mcp/02-claude-mcp.mp4) · 72 s

**Recorder:** VHS (terminal), not agent-browser. Output `demo/lab-l04-mcp/02-claude-mcp.mp4`.
Tape file: `demo/lab-l04-mcp/02-claude-mcp.tape` (content below). Run
`vhs demo/lab-l04-mcp/02-claude-mcp.tape` from the repo root.

**Preconditions:**
- API running on http://localhost:3001; `.mcp.json` in the repo root defines the `devdigest`
  server (`pnpm --silent --dir mcp-server start`, `DEVDIGEST_API_URL=http://localhost:3001`).
- The `devdigest` MCP tools (`get_blast_radius`, `list_agents`, `run_agent_on_pr`, `get_findings`)
  must be **pre-approved** in Claude Code (project permissions, for example allow the
  `mcp__devdigest` server), so no permission prompt blocks the recording. Check by running
  the prompts once by hand before filming; also approve the project MCP server on first start.
- PR #3 of `maksimvoevodskij81/dev-digest` is synced and the agent **Security Reviewer** exists.
- The terminal font supports Cyrillic (the prompts are in Ukrainian).

**Changes data:** one Security Reviewer run on PR #3 (a real model call; findings are stored
in the dev DB). The blast radius call changes nothing.
**Not filmed:** the model's wait is not cut. A real run takes about 15 s, so the tape waits
on screen text instead of editing the video.

1. In the repo root run `claude`. Wait for the prompt.
   Caption: Claude Code in the DevDigest repo — the devdigest MCP server is already connected
2. Ask: «Покажи карту впливу (blast radius) для PR №10 у maksimvoevodskij81/dev-digest».
   Caption: Homework: ask for the blast radius of the same PR #10
3. Wait for the `get_blast_radius` tool call and the answer. Hold on the 2 callers (`routes.ts:65`, `feature-models.ts:55`) and the 3 endpoints.
   Caption: Claude calls get_blast_radius — the same 2 callers and 3 endpoints as the page
4. Ask: «Зроби ревʼю PR №3 у maksimvoevodskij81/dev-digest агентом Security Reviewer і скажи, чи є критичні знахідки».
   Caption: Lab: review a PR with a DevDigest agent, from the terminal
5. Wait for the chain `list_agents` → `run_agent_on_pr` → `get_findings` and the answer. Hold on the verdict.
   Caption: list_agents, run_agent_on_pr, get_findings — one real run, about 15 seconds

The count of findings is not promised: the last run found 2 CRITICAL SSRF findings, a new run
may differ.

### Tape: `demo/lab-l04-mcp/02-claude-mcp.tape`

```tape
Output demo/lab-l04-mcp/02-claude-mcp.mp4

Set FontSize 18
Set Width 1440
Set Height 900
Set Theme "Catppuccin Mocha"
Set TypingSpeed 40ms

# 1. Start Claude Code in the repo root
Type "claude"
Enter
Wait+Screen@30s /Try|\? for shortcuts/
Sleep 2s

# 2-3. Blast radius for PR #10 (same map as the UI block)
Type "Покажи карту впливу (blast radius) для PR №10 у maksimvoevodskij81/dev-digest"
Enter
Wait+Screen@60s /routes\.ts:65/
Wait+Screen@10s /secrets-status/
Sleep 6s

# 4-5. Lab scenario: Security Reviewer on PR #3
Type "Зроби ревʼю PR №3 у maksimvoevodskij81/dev-digest агентом Security Reviewer і скажи, чи є критичні знахідки"
Enter
Wait+Screen@120s /get_findings/
Wait+Screen@60s /CRITICAL|critical/
Sleep 8s
```

How to read the tape: `Wait+Screen` matches the whole visible screen, so each regex must come
from the **answer**, not from the typed prompt. `routes\.ts:65` and `secrets-status` appear only
in the blast radius answer. `get_findings` appears only after the tool call. `CRITICAL` in
capitals is not in the typed Ukrainian prompt. If a wait times out, re-run the prompts by hand
and adjust the regex to the real wording.
