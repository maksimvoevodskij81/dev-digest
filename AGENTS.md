# DevDigest - agent guide

Local-first AI PR reviewer. Course starter: the base flow works end to end; each lesson adds one feature.

## Before answering
Always search the relevant package's `docs/`, `specs/` and `INSIGHTS.md` for what the
user asks about FIRST - they are curated and may already answer it - then read code.

## Session protocol (insights loop)
- Start: before touching a package, read its `INSIGHTS.md` and summarize the top 3
  relevant points back. This proves the file was really read.
- End: when a code task is done, run /engineering-insights. Do not skip the check,
  even if it ends with "nothing new".

## Conventions (not obvious from code)
- NOT a monorepo workspace - each package has its own package.json/lockfile; cross-package
  code is shared via tsconfig path aliases.
- `@devdigest/shared` contracts live in two copies: `server/src/vendor/shared/` and
  `client/src/vendor/shared/`. Change BOTH copies in the same commit; they must stay identical
  (enforced by `server/test/vendor-shared-sync.test.ts`; only listed exceptions may differ).
  Prefer additive changes; never silently change the meaning of an existing field.
- Before you say "done": typecheck + unit tests in every package you touched.

## Do-not-touch
- Existing files in `server/src/db/migrations/` - never hand-edit; generate a new migration.
- Lock files (pnpm-lock.yaml, package-lock.json) - only via the package manager.
- `server/clones/` - runtime data. `.env` files and `~/.devdigest/secrets.json` - never print keys.

## Use when
- Stack, commands, architecture, how to run -> read `README.md`
- Working inside a package -> read that package's AGENTS.md: `server/AGENTS.md`,
  `client/AGENTS.md`, `reviewer-core/AGENTS.md`, `e2e/AGENTS.md`, `mcp-server/AGENTS.md`
- DevDigest from Claude Code (MCP tools, `.mcp.json`) -> read `mcp-server/README.md`
- Tests -> read `TESTING.md`
- Agent prompt templates -> read `docs/agent-prompts/`
- A new feature (Spec-Driven Development) -> `specs/README.md` and `.claude/agents/README.md`:
  spec-creator -> implementation-planner -> /run-plan -> plan-verifier
