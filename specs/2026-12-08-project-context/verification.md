# Verification - Project Context Folder

Verifier: `plan-verifier` (sonnet), 2026-12-08, range `3764fa6..e2845f2`.
Verdict: **PASS - 39/40 AC done, AC-40 pending** (T15 real-LLM demo waits for PR #11, the invariants doc on the default branch).
Update 2026-12-09 (main session): AC-40 **done** after #11 merged - see `demo.md` (PR #14, finding cites `docs/architecture/module-boundaries.md`). Now **40/40**.

Architecture review (`architecture-reviewer`, same range): 1 major + 3 minors.
- Major A6 (`trace.ts` edited) - false positive: the current rule (root `AGENTS.md`, reviewer rule A6) allows additive edits made identically in both copies; `vendor-shared-sync.test.ts` passes. The stale line in the `frontend-architecture` skill was fixed (eba079b).
- Minors kept on purpose: the service imports `platform/clone-docs` (same precedent as `platform/contained-read`); run-executor gets `ProjectContextService` as an injectable constructor parameter (testable via `Pick<>`), no container getter; contract comment drift between the two `trace.ts` copies existed before this branch.

| AC | Tasks | Status | Evidence |
|---|---|---|---|
| AC-1..5 discovery, excludes, fields, types, custom roots | T4, T5, T6 | done | `clone-docs.test.ts`, `project-context-helpers.test.ts`, `project-context-service.test.ts` [7aee582, 2951da2, 184ee5e] |
| AC-6, 7 empty states | T6, T10, T11 | done | service `not_cloned`; `ProjectDocsPicker.test.tsx`, `ProjectContextView.test.tsx` [184ee5e, 190f841, 5cda5f9] |
| AC-8, 9 preview; unlisted path = 404, nothing read | T6, T7 | done | service test; `project-context.it.test.ts` [184ee5e, e2845f2] |
| AC-10..12, 14 page list, search, preview, used-by, view-only | T5, T11 | done | `ProjectContextView.test.tsx`; `project-context-routes.test.ts` (no document write routes) [5cda5f9, e2845f2] |
| AC-13 attach on page shows in agent tab | T6, T7, T9, T11 | done | hooks invalidation test; IT two-surface case [1afca0c, e2845f2, 5cda5f9] |
| AC-15, 16 agent Context tab, skill section | T10, T12, T13 | done | `ContextTab.test.tsx`, `ProjectContextSection.test.tsx` [bbc1acd, cb7a80d] |
| AC-17, 18 paths only, no version bump | T3, T6, T7, T12, T13 | done | repository IT (owner + path only, versions stay 1) [c5a2e28, 184ee5e] |
| AC-19 only listed paths attachable | T5, T6, T7 | done | service test, IT 422 |
| AC-20, 21 active repo, "not in this repo" | T6, T10, T12 | done | service + picker tests [190f841] |
| AC-22 same tokenizer | T6 | done | service test |
| AC-23, 24 "tokens total" footer, budget warning, old copy removed | T10, T11 | done | picker test; `context.json` has no chunks / Re-index / `.devdigest/specs/` |
| AC-25 order agent -> skills, dedupe | T5, T6, T8 | done | service + executor tests [184ee5e, c981fed] |
| AC-26, 27 `## Project context`, untrusted delimiter, guard | T2, T8 | done | `prompt-project-docs.test.ts` [d81525d] |
| AC-28 no extra LLM call | T2, T8 | done | "same number of LLM calls"; executor "calls container.llm once" |
| AC-29..31 skip reasons, over_budget, too_large | T4, T5, T6 | done | `clone-docs.test.ts`, service tests |
| AC-32 no section when nothing resolved (byte-identical prompt) | T2, T8 | done | `prompt-baseline.test.ts` (written before the change) |
| AC-33 one Live Log line on every terminal path | T5, T8 | done | executor tests: done, failed, cancelled, resolver error, provider error, diff-load failure |
| AC-34, 35, 37 trace list, `specs_read`, failed/cancelled traces | T1, T8, T14 | done | executor tests, contract test [1fcc0a1, c981fed] |
| AC-36 exact rendered text, full text in UI | T8, T14 | done | `renderProjectDoc` in trace; `ProjectContextTrace.test.tsx` [4983137] |
| AC-38 per-doc and total tokens in UI | T14 | done | `ProjectContextTrace.test.tsx` |
| AC-39 reusable resolved shape (service API, no HTTP text route) | T1, T6 | done | `resolveForAgent`, `resolveForAgentRepo` |
| AC-40 reviewer cites the attached doc (real LLM) | T15 | done | `demo.md`: PR #14, CRITICAL finding cites MB-1 in `docs/architecture/module-boundaries.md` |

Commands: server typecheck + unit 502/502; server integration 64/64 (main session, Postgres via Colima); reviewer-core 38/38; client 282/282; mcp-server 11/11.
