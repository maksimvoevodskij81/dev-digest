# Project Context - live demo log (T15, AC-40)

Date: 2026-12-09. Repo `maksimvoevodskij81/dev-digest`, model `openrouter / deepseek/deepseek-v4-flash` (General Reviewer).

## Setup
1. #11 merged `docs/architecture/module-boundaries.md` (rules MB-1..MB-3) into `main`.
2. `POST /repos/:id/resync` -> the clone moved to `2028767 Merge pull request #11`; the Project Context list now has
   `docs/architecture/module-boundaries.md`.
3. Attached it to **General Reviewer** (`PUT /repos/:id/project-context/attachments`, `owner_kind: agent`).
4. Test PR #14 `[DEMO, do not merge] feat(reviews): finding count endpoint` (branch `demo/l05-mb1-violation`):
   adds `GET /reviews/:id/finding-count` in `server/src/modules/reviews/routes.ts` with a direct
   `container.db` query and imports from `drizzle-orm` and `../../db/schema/reviews.js` - a new MB-1 violation.

## Run
`POST /pulls/:id/review {agentId: General Reviewer}` -> Live Log:
```
Diff ready — 1 changed file(s); starting 1 agent run(s)
project context: 1 attached, 0 skipped (221 tokens)
Reviewing 1 changed file(s) in one pass
all files: 1 candidate finding(s)
```
Trace: `specs_read: ["docs/architecture/module-boundaries.md"]`, `project_context` has the rendered doc
(`<untrusted source="project-doc:...">`), stats `tokens_in 2489, tokens_out 1568, grounding 1/1 passed`.

## Result - the reviewer cites the doc (AC-40 done)
Verdict **request_changes**. Finding (CRITICAL, `server/src/modules/reviews/routes.ts:6-31`):
> **Route file directly queries the database, violating module boundary MB-1** - "... This directly violates the
> documented architecture invariant **MB-1** in `docs/architecture/module-boundaries.md`, which states: 'Route files
> ... must not import from `server/src/db/` (no `db/schema`, no Drizzle tables, no `container.db` queries).' ..."

## Found on the way (not part of this feature)
The first run on #14 saw an **empty diff** (`Diff ready — 0 changed file(s)`) and approved. Cause: the clone does
not have the PR head commit, so `git diff` fails, and the fallback reads `pr_files`, which is filled only by
`GET /pulls/:id` (opening the PR page). A review started by API right after polling has no files. In the UI the
page is always opened first, so users do not hit it; MCP `run_agent_on_pr` can. Open question, left for later.
