# mcp-server insights

Append-only. Each entry: date, what, evidence (file:line). Only what is not obvious from the code.

## What Works

## What Doesn't Work
- 2026-12-08 · Passing an unknown `agentId` to `POST /pulls/:id/review` gives HTTP 500 whose body contains the raw SQL query; validate the agent first (`pickAgent`) and never forward API error bodies to the model · evidence: mcp-server/src/api.ts:31 (api), mcp-server/src/resolve.ts (pickAgent)

## Codebase Patterns
- 2026-12-08 · `POST /pulls/:id/review` is fire-and-forget: it returns `run_id` at once and the review runs in the background, so a caller that needs the verdict must poll `GET /pulls/:id/runs` until `status != 'running'`, then read `GET /pulls/:id/reviews` by `run_id` · evidence: server/src/modules/reviews/service.ts:131 (runReview), mcp-server/src/tools/run-agent-on-pr.ts (registerRunAgentOnPr)

## Tool & Library Notes
- 2026-12-08 · Recording Claude Code with VHS: launch `claude --strict-mcp-config --mcp-config demo/<scenario>/mcp-demo.json --allowedTools mcp__devdigest` — a project `.mcp.json` server shows a "New MCP server found" dialog whose default is "Continue without", which silently records a session with no tools · evidence: docs/demos/lab-l04-mcp.md (Video 2)

## Decisions
- 2026-12-08 · `.mcp.json` launches the server with `pnpm --silent --dir mcp-server start`, not `npx tsx`: tsx lives only in mcp-server/node_modules (npx at the root would download it), and `--silent` keeps pnpm's `> script` banner off stdout, which is the protocol channel · evidence: .mcp.json:4

## Recurring Errors & Fixes

## Session Notes
- 2026-12-08 · L04 HW: get_blast_radius → GET /pulls/:id/blast, demo videos · appended 1 entry (VHS + strict MCP config); unit 11/11
- 2026-12-08 · L04 lab: devdigest-mcp (5 tools, stdio, .mcp.json) · appended 3 entries (fire-and-forget review, pnpm --silent launch, 500 leaks SQL); unit 7/7, live stdio calls incl. one real review

## Open Questions
