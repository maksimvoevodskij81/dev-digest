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
