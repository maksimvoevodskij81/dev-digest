# Demo: Lab 3 + Homework 3 — Intent Layer, Smart Diff (DevDigest)

Scenario for the `demo-video` skill (`/demo-video docs/demos/lab-l03-subagents.md`). Each `## Video N`
becomes `demo/lab-l03-subagents/0N-<name>.mp4` (git-ignored). `Caption:` lines appear on screen.
Steps marked **(changes data)** change the dev DB. `**Status:**` lines are written by `scripts/mark.mjs`.

- **Video 1 is the required homework demo (1–3 min)** — it follows the homework's «Як перевірити»
  (`docs/lab3/hw3-smart-diff.md`, "Video script").
- **Video 2 is the lab demo** — the Intent Layer card on the PR Overview.

Common setup: stack running, 1440×900, dark theme. Repo `maksimvoevodskij81/dev-digest`
(id `779f2377-74df-456f-87cd-6937f7aa6367`), test PR #8 "per-client request throttle"
(`b68cbee5-4974-40af-9122-a0eaef322411`; fork PR https://github.com/maksimvoevodskij81/dev-digest/pull/8).
PR #8 changes: `server/src/platform/throttle.ts` (core), `server/test/throttle.test.ts` (tests),
`server/.env.example` (wiring), `server/README.md` (docs), `server/pnpm-lock.yaml` (boilerplate),
`server/package.json` (core).

---

## Video 1 — Smart Diff: files grouped by role, findings in the diff (homework «Як перевірити»)

**Status:** ✅ recorded 2026-12-02 · [01-smart-diff.mp4](..\..\demo\lab-l03-subagents\01-smart-diff.mp4) · 60 s

**Preconditions:** PR #8 synced, files loaded, all 5 agents already ran once (findings exist in
`throttle.ts`, incl. a CRITICAL off-by-one at line 42).
**Changes data:** one more General Reviewer run on PR #8 (≈ $0.001).

1. Open `/repos/779f2377-74df-456f-87cd-6937f7aa6367/pulls/8?tab=diff`.
   Caption: Test PR #8: a lock file, core logic, a test, a config and docs
2. Hold on the five group headers: Core, Tests, Wiring, Docs, Boilerplate.
   Caption: Smart Diff groups files by role — core first, docs and boilerplate collapsed
3. Click the **Boilerplate** group's file `server/pnpm-lock.yaml` to expand it.
   Caption: The lock file sits in Boilerplate — out of the reviewer's way
4. Click **Run Review**, then **General Reviewer** **(changes data)**.
   Caption: Run a review — counters refresh when the run finishes, no reload
5. *(off camera)* Wait until the run finishes (≈ 20–40 s).
6. Hold on the **Core** header ("files with findings" counter) and the dot next to `throttle.ts`.
   Caption: The group counts files with findings; the file shows a severity dot
7. Scroll to line 42 of `server/src/platform/throttle.ts`; hold on the blocker bar and the finding card under the line.
   Caption: The finding sits under its line — off-by-one lets one extra request through
8. Click **Original order**, hold, then click **Group by role**.
   Caption: Original order is one click away — and back
9. Hold on the Core group.
   Caption: Why no model for grouping? Path rules are instant, free and deterministic — the same PR always groups the same way

## Video 2 — Lab: Intent Layer on the PR Overview

**Status:** ✅ recorded 2026-12-02 · [02-intent-layer.mp4](..\..\demo\lab-l03-subagents\02-intent-layer.mp4) · 20 s

**Preconditions:** PR #8 has a stored intent (computed during the first review).
**Changes data:** one intent recompute (≈ $0.0005).

1. Open `/repos/779f2377-74df-456f-87cd-6937f7aa6367/pulls/8`.
   Caption: Intent Layer — a cheap model reads the PR title, body and hunk headers, not the whole diff
2. Hold on the **Intent** card: the intent sentence, **In scope**, **Out of scope**.
   Caption: What the PR is meant to do — and what it is not
3. Click **Recompute** **(changes data)**.
   Caption: Recompute re-derives it on demand; reviews reuse the stored intent
4. *(off camera)* Wait until the card stops showing "Recomputing…" (≈ 5–15 s).
5. Hold on the refreshed card.
   Caption: Every review agent gets this intent plus a scope rule — findings stay on what the PR set out to do
