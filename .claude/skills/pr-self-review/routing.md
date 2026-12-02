# pr-self-review — routing

## §1 Diff scope
- Base: `git merge-base origin/main HEAD` (run `git fetch origin main` first if origin is stale).
- Included: committed-not-merged, staged, unstaged, untracked files.
- Reviewed lines: added/modified only (`git diff -U0`). Deleted files are noted, not reviewed.
- **Excluded paths** (never reviewed):
  - `**/vendor/shared/**` existing files *(new files there ARE reviewed for contract drift)*
  - `server/src/db/migrations/**` (generated) — but an edit to an existing migration is CRITICAL (gate §2)
  - `**/pnpm-lock.yaml`, `**/package-lock.json`, `**/node_modules/**`
  - `server/clones/**`, `.next/**`, `dist/**`, `coverage/**`
  - Pure docs: `*.md` outside `.claude/skills/**` (skill files are reviewed for frontmatter only)

## §2 Buckets → skills

| Bucket | Paths | Skills (read the *Review checklist* of each) |
|---|---|---|
| **UI** | `client/src/**/*.{ts,tsx}` (not tests), `client/messages/**` | `frontend-architecture`, `react-best-practices`, `next-best-practices` |
| **UI tests** | `client/src/**/*.test.{ts,tsx}` | `react-testing-library` (style only — never CRITICAL) |
| **Backend** | `server/src/**/*.ts` (not tests) | `onion-architecture`, `fastify-best-practices`, `drizzle-orm-patterns`, `postgresql-table-design` (schema files only) |
| **Backend tests** | `server/test/**`, `server/src/**/*.test.ts` | naming rule: DB-touching tests must be `*.it.test.ts`; mocks from `src/adapters/mocks.ts` |
| **Engine** | `reviewer-core/src/**` | `reviewer-core/AGENTS.md` purity rules (no I/O, untrusted input via `wrapUntrusted()`, public API only via `src/index.ts`) |
| **Harness** | `.claude/skills/**/SKILL.md`, `AGENTS.md`, `CLAUDE.md` | frontmatter has `name` + `description` (+ `version` for our own skills); CLAUDE.md stays a `@AGENTS.md` import |

Each bucket also gets the touched package's `INSIGHTS.md` as extra criteria.

## §3 Cross-cutting checks (run once, whatever the buckets)
- **Contract drift:** for every new/changed file under `server/src/vendor/shared/` there must be an
  identical file under `client/src/vendor/shared/` (and vice versa). Compare with `diff -q`.
- **security:** secrets/keys in code or logs, unscoped queries (`workspaceId` missing), path
  traversal on user-supplied paths, raw error messages returned to clients.
- **zod / typescript-expert:** `any` in new public types, unchecked `as` casts on external input,
  request bodies not validated by a Zod schema.

## §4 Fan-out rule
- ≤ 3 files in one bucket → inline review, no subagents.
- Otherwise one subagent per non-empty bucket, launched in parallel; the cross-cutting pass
  runs inline in the orchestrator.
