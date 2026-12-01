# pr-self-review — gate

## §1 Deterministic checks (per touched package)
| Package | Commands (run inside the package) |
|---|---|
| `server/` | `pnpm typecheck` · `pnpm exec vitest run --exclude '**/*.it.test.ts'` |
| `client/` | `pnpm typecheck` · `pnpm test` |
| `reviewer-core/` | `npm run typecheck` · `npm test` |
Integration tests (`*.it.test.ts`, need Docker) are NOT part of the gate; list them as a
reminder when server DB code changed. Any failing command → BLOCKED, LLM passes skipped.

## §2 CRITICAL catalog (blocks)
From the owning skills' checklists — the skill file is the source of truth; this is a summary.
- **Backend / onion:** `container.db` or `container.github()/git/llm()/secrets` in `routes.ts`;
  `modules/*` importing `src/adapters/*`; service importing Fastify types or returning HTTP codes.
- **UI / frontend-architecture:** `fetch`/`api.*` inside a component; user-visible string not in
  `client/messages/en`; edit to an existing file in `src/vendor/ui/primitives`, `src/vendor/ui/kit` or `src/vendor/shared` (`nav.ts` is allowed).
- **Repo rules (AGENTS.md):** edit to an existing file in `vendor/shared/` or `db/migrations/`;
  lockfile changed without a matching `package.json` change.
- **Cross-cutting:** contract drift between server/client vendor copies; secret or key in code/logs;
  new query reading/writing another workspace's rows.
Everything else from the checklists is WARNING or INFO.

## §3 Suppression
- Same-line comment: `// pr-self-review-ignore: <reason>` (or `{/* pr-self-review-ignore: <reason> */}` in JSX).
- A suppression without a reason is itself a WARNING.
- The report lists every suppression with file:line and reason.

## §4 Override (escape hatch)
- `PR_SELF_REVIEW_OVERRIDE="<reason>"` in the environment → verdict `✅ PASS (override)`.
- Criticals are still printed; the reason is printed at the top so it can go into the PR description.

## §5 Report format
```
## PR self-review — ⛔ BLOCKED — do not merge (2 critical)   |   ✅ PASS
Base: <sha> · Files: 7 (UI 4, Backend 3) · Mode: fan-out (2 subagents)
Checks: server typecheck ✅ · server unit ✅ (183) · client typecheck ✅ · client test ✅ (61)
Skills: UI → frontend-architecture, react-best-practices, next-best-practices
        Backend → onion-architecture, fastify-best-practices, drizzle-orm-patterns

### CRITICAL (verified)
- server/src/modules/skills/routes.ts:42 — onion-architecture: container.db in route → move query to SkillsRepository
### WARNING
- …  (incl. CRITICALs downgraded after verification, marked "unconfirmed")
### INFO
- …
### Legacy (untouched lines, not blocking)
- …
### Suppressions (n)
- …
```
