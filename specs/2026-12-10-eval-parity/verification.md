# Verification - Eval parity (A callout, B estimate, C run all, D skill with/without)

Plan: `plan.md` rev 2 (23 tasks) · Spec: `spec.md` P-1..P-50 + Amendments SA-1..SA-7 · Range: `6de041e..HEAD`
Date: 2026-12-10 · Verdict: **PASS** (plan-verifier; architecture-reviewer PASS, 1 minor fixed in `aa3ffba`)

## Checks (main session)
| Check | Result |
|---|---|
| server typecheck | ✅ |
| server unit (`vitest --exclude *.it.test.ts`) | ✅ 880/880 |
| `pnpm verify:l06` (no model, no Docker) | ✅ 17 files / 282 tests, ~2.3 s |
| client typecheck + tests | ✅ 463/463 |
| reviewer-core | ✅ 46/46 |
| Docker ITs `eval-parity` + `eval-pipeline` + `eval-concurrency` | ✅ 23/23 |
| grep `@ts-ignore` / `.only` / `.skip` in changed files | none |

The T14 IT found one real bug outside its task: the agent overview returned 500 when a stored config had no
`skills` array (callout `skillsLabel`). Fixed in `b132733` with a unit test.

## Traceability (plan-verifier)
All 50 ACs trace to a task, a test file and a commit: T1 `84df63d` contracts · T2 `e98cc54` schema/migration 0016 ·
T3 `0b73adc` i18n · T4 `c1b467d` callout · T5 `628367c` estimate · T6 `4ea0a8a` pairing · T7 `b0726b9` hooks ·
T8 `ee302f9` repository · T9 `3eb386d` helpers · T10 `2088065` run service · T11 `cc7c1ca` estimate service ·
T12 `588deaa` query service · T13 `e1a185e` batch service · T14 `57ed636` routes + ITs · T15 `e0a3277` run dialog ·
T16 `19ea84f` callout banner · T17 `bd37d1d` run detail · T18 `12f2190` compare skill · T19 `ddf8868` cases panel ·
T20 `939ae17` lift panel · T21 `bbb62c1` dashboard run all · T22 `e9054f8` agent dashboard.

IT coverage of the review blockers: cap race 500 -> 501 -> 422 with zero rows; two service instances confirming at
once -> one 202, one 409 `batch_active`; manual start racing admission -> that owner skipped `run_active`;
confirm -> reap -> `current` = `interrupted` with all items; paired skill run = executions x 2 model calls;
P-47 full-table snapshots unchanged; estimate writes nothing and calls no model.

## Live (T23)
- Endpoints: `GET /agents/:id/eval-estimate` (General Reviewer: 10 executions, ~$0.0035, ~2.4 min, basis owner+model,
  4 runs), `/eval-run-all/plan`, `/eval-batches/current`, overview callout ("recall up 29 pts, v5 -> v6").
- **Paired skill run** (`server-layering` on host Security Reviewer, 4 cases x 2 arms, deepseek-v4-flash):
  done; cost $0.00282 vs estimate $0.00278 (+1.4 %); 132 s vs estimate 114 s; lift recall +0.33;
  `n-plus-one-activity` **helped**, 3 cases no_effect_pass.
- **Reaper, live by accident:** an earlier paired run was cut by a dev-server restart (tsx watch on a file edit); on
  boot it became `failed` - "interrupted (server restart)", as designed.
- Run all batch live: recorded in the demo video (see `docs/demos/hw-l06-eval-pipeline.md`).

## Known limitations
- L-P1: a provider call that ignores abort cannot be cancelled; after the runner deadline the batch moves on and the
  zombie call may overlap the next run (documented in `server/README.md`).
- Single API instance assumed for the reaper (unchanged from the base feature); batch admission does not rely on it.
