# Cross-model review - Eval Pipeline plan

Reviewer: `openai/gpt-6.2-sol` via OpenRouter (plan author: Claude Opus 5.5 implementation-planner). Date: 2026-12-09. Input: spec.md + plan.md (draft). Tokens in/out: 26200/1434, cost $0.0798385, 79 s.

## 1. Verdict — Rework

Keep the module split, but fix the snapshot, timeout, and case-write protocols before parallel implementation. The traceability table maps all 74 ACs to tasks; it does not prove the proposed behavior meets them.

## 2. Blocking issues

| Task / AC | What is wrong → Fix |
|---|---|
| **T5, T7, T8 — AC-18, AC-24–26, AC-33, AC-68(e)** | Run creation reads cases, dataset version, agent config and skills separately. A concurrent edit can freeze old cases under a new dataset version. Read all snapshot inputs through the same transaction and consistent DB snapshot, including the existing agent/skill repository reads; insert `queued` before commit and schedule only after commit. Map only the active-run constraint to 409, outside the failed transaction; handle the race where the winner finishes before lookup. Add Postgres tests for concurrent starts and writes during snapshot assembly. The current gated-LLM fake only tests changes *after* capture. |
| **T2, T5, T7 — AC-5, AC-9, AC-16, AC-18; NF-3** | G1 misreads AC-18: draft writes **never** bump the counter. A transaction alone also does not prevent double-confirm bumps or concurrent creates exceeding 200 cases. Serialize owner cap checks and case writes, make confirmation a conditional `draft → active` transition, and map name/source unique violations to readable 422s. Test draft/active version transitions and concurrent confirms/creates against Postgres. |
| **T7, T13, T19 — AC-3–10, AC-17, AC-65** | Save accepts a client diff, then rebuilds provenance from current rows. A re-sync or decision change between preview and save can pair an old diff with a new head SHA or decision. Bind save to a server-authenticated preview or reject stale previews and regenerate; preserve explicit user edits separately from source metadata. Verify the finding belongs to the route’s agent and workspace. Recompute blocking validation after edits so AC-10 can be fixed in the editor. Test changes **between preview and save**, not just after create. |
| **T8, T10 — AC-27, AC-30–33a, AC-71, AC-73; NF-5** | `Promise.race` times out the waiter, not the execution. The next trial can overlap a live provider request or its repair calls. Propagate cancellation through reviewer-core and provider calls, or demonstrate equivalent termination before starting the next trial. Assert both diff and PR metadata are wrapped, and redact provider/repair exceptions before logging or returning errors; a happy-path diff-marker grep misses leaks. Await the reaper before accepting starts and enforce the stated single-instance assumption; otherwise startup can fail another instance’s live run. |
| **T2, T5, T9, T10 — AC-63, AC-65, AC-66** | “Unused by code” is not proof deployed tables are empty. Complement the legacy table or add a checked migration/backfill path for existing rows. Enforce that the cascade FK agrees with `owner_kind`, `owner_id`, and workspace; “exactly one FK set” is insufficient. Scope results through their workspace-scoped parent. Test foreign run IDs in detail, compare and promote; foreign case IDs in subset starts; foreign host IDs; and both owner cascades. |
| **T3, T6, T8 — AC-29, AC-31, AC-35–41, AC-43, AC-45** | The tests can pass with macro-averaging or inconsistent trial rollups. Add unequal-denominator fixtures with mixed errors, duplicate TPs, all-dropped citations, and a single finding spanning disjoint positive and negative expectations (TP **and** execution failure). Specify one case rollup for rows, detail and compare, with error precedence and all-trials pass. Assert exact counts, null metrics, and null total cost if any execution cost is unknown. |
| **T5, T6, T9, T12, T16, T18, T20 — AC-15, AC-20, AC-23, AC-30, AC-49, AC-52, AC-55–57, AC-59–62; NF-6** | A limited history query cannot guarantee all in-range trend points or find the previous comparable run. Separate bounded history from trend/comparable queries; project metadata without fetching frozen diffs. Dashboard recents must be agent-only, and polling cannot depend on an active run remaining in the newest 20. On completion refresh case lists/details as well as summaries; scope cache keys by workspace. Pass the selected host through **every** skill start path, including row Run and Run on save. Use a typed missing-key error: a generic 500 is not a skip reason. Test these paths with old runs, overlapping starts, and a workspace switch. |

## 3. Non-blocking improvements

- No obvious same-group owned-path collision. Freeze the T11 message keys and T12 hook interfaces before UI fan-out; name a single owner for follow-up edits.
- **T9:** Add a DB-backed Promote assertion: exactly one new version, correct frozen fields, unchanged skill links, and no version on a no-op. A service spy cannot prove those invariants.
- **T15/T21:** Bound the quadratic prompt diff and test keyboard focus return, not just Esc. **T10:** Measure dashboard/history against the 500-run fixture; move the strict scorer wall-clock assertion to a benchmark to avoid flaky verification.

## 4. Things the plan does well

- Separates pure scoring from execution and excludes normal review writes.
- Preserves frozen case identity after deletion and freezes skill bodies, not just version IDs.
- Uses a DB uniqueness constraint rather than relying on a preflight active-run check.
- Keeps new contracts additive and makes the model-free verifier distinct from the live sensitivity demo.
