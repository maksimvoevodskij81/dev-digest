# Demo: Homework L06 — Eval Pipeline (DevDigest)

Scenario for the `demo-video` skill. Recorded in 3 parts (eval runs take minutes and `agent-browser wait` stops after
25 s, so the runs were awaited between parts) and concatenated: `demo/hw-l06-eval-pipeline/hw-l06-eval-pipeline.mp4`.

## Video 1 — finding → case → run → metrics → change prompt → second run → comparison

**Status:** ✅ recorded 2026-12-09 · [hw-l06-eval-pipeline.mp4](../../demo/hw-l06-eval-pipeline/hw-l06-eval-pipeline.mp4) · 123 s

**Preconditions:** General Reviewer with 9 curated cases and the sensitivity runs (see
`specs/2026-12-09-eval-pipeline/demo.md`); current prompt v5; a fresh accepted General Reviewer finding on PR #3.
**Changes data:** one case created, two eval runs (10 cases each), Promote of v2 (agent version 6).

1. PR #3 → Agent runs: the accepted SSRF finding → **Turn into eval case** → the Case Editor shows a must_find
   prefilled with file + line range and the frozen PR diff → Save. (`02-a-case.steps.json`)
2. Eval Dashboard → General Reviewer dashboard: metric cards, trend with a dataset-change marker, history → **Run eval**.
3. Run A (prompt v5) done → select it and the v2 baseline → **Compare**: deltas, "different case sets" warning, case and
   config changes, prompt diff → choose v2 → **Promote v2** → confirm → **Run eval**. (`03-b-promote.steps.json`)
4. Run B done → select A and B → **Compare v5 → v6**: recall 71% → 100%, precision 80% → 100%, 4 cases Fail/Error → Pass.
   (`04-c-compare.steps.json`)

## Video 2 — L06 lab: evals for the harness (put first in the combined video)

**Status:** ✅ recorded 2026-12-10 · [01-lab.mp4](../../demo/hw-l06-eval-pipeline/01-lab.mp4) · 51 s

**Preconditions:** the fork is public; CI runs of the lab PR (#15 run 2, green) and demo PR #16 (red) exist.
**Changes data:** none (GitHub pages only, read-only).

1. `evals/skills/unit-testing/` on GitHub → `unit-testing.cases.ts`: 4 cases in git, practices checked by code.
2. `docs/lab6/l06-results.md`: test-writer series v1 → v2 → v3 (`// Covers:` 0% → 100%), skill benchmark 90% vs 20%.
3. Actions run of the lab PR: all 5 eval jobs green, only changed skills/agents evaluated.
4. Actions run of demo PR #16 (2 rules removed from the skill): skills job red → PR blocked; agents/workflow skipped.

Combined file for the PR: `demo/hw-l06-eval-pipeline/l06-lab-and-hw.mp4` = Video 2 (51 s) + Video 1 (123 s) = 174 s.

## Video 3 — eval parity: estimate, Run all, skill with vs without, change callout

**Status:** ✅ recorded 2026-12-10 · [05b-results.mp4](../../demo/hw-l06-eval-pipeline/05b-results.mp4) · 30 s

**Preconditions:** General Reviewer has 10+ active cases and past runs; skill `server-layering` is linked to
Security Reviewer and has 4 active cases (copied from General Reviewer); no active eval run or batch.

**Changes data:** one Run all batch (General Reviewer 10 executions + server-layering 4 cases x 2 arms; ~$0.006).

1. Eval Dashboard: the Skills table shows each skill's recall lift.
   Caption: Skills table: each skill's recall lift, measured with and without the skill
2. Click **Run all evals**: the plan lists every owner, executions, cost from past runs, skip reasons, the 500 cap.
   Caption: Before any spend: owners, executions and cost from past runs; skips explained; 500 cap
3. **Confirm and start** *(changes data, off camera ~5 min)*; the batch panel shows Running, then **Latest batch · Done**.
   Caption: (cut: ~5 min later) Batch done: every owner's outcome, metrics and real cost
4. Skill `server-layering` → **Evals** tab: the Skill lift panel (with / without per metric, helped / hurt counts,
   extra cost per case).
   Caption: Skill lift: same cases with and without the skill - helped / hurt per case
5. General Reviewer dashboard: the callout above the metrics.
   Caption: Callout: what changed since the previous run - built from data, not by a model

**Note:** the recording uses two files, `05a-runall` (plan dialog) and `05b-results` (after the batch), because the
runner's wait step caps at 25 s. The combined video is `l06-lab-and-hw-v3.mp4` (lab, Video 1 re-shot parts, Video 3).
Video 1's compare part was re-shot after the partial-cost change as `03a-compare-promote` (read-only: compare v2 → v5,
cost "≥ $0.0058 → ≥ $0.0022") + the original promote recording from 0:37.8 (`03b-tail`, the second run), because
Promote v2 can not be clicked again (v2 is the current prompt now).
