---
name: pr-self-review
description: "Manual pre-PR gate for DevDigest. Run ONLY when the user invokes /pr-self-review or explicitly asks to self-review local changes before opening a PR. Collects all open changes vs origin/main, runs typecheck + unit tests per touched package, routes changed files to the project's skills per bucket (client → frontend-architecture/react/next, server → onion-architecture/fastify/drizzle), verifies every CRITICAL, and returns PASS or BLOCKED (do not merge). Workflow skill — orchestrates other skills, holds no review knowledge itself."
disable-model-invocation: true
version: 1.0.0
---

# PR Self-Review — manual pre-PR gate

Workflow (dispatcher) skill: it computes the diff, runs cheap checks, then delegates each
changed file to the skills that own that surface, and turns their findings into a verdict.

- **Invocation:** manual only (`/pr-self-review`). No hook on `git push` — auto-run is off by design.
- **Blocks:** ≥ 1 *verified* CRITICAL in changed lines, or a failing typecheck/unit test.
- **Never blocks:** WARNING / INFO, legacy issues on untouched lines, suppressed lines.

Companion files: [routing.md](routing.md) (diff scope + file → skill map) ·
[gate.md](gate.md) (checks, CRITICAL catalog, suppression, override, report format).

## Procedure — run in order, stop early on a hard failure

### 1. Scope the diff
Per [routing.md §1](routing.md):
```sh
BASE=$(git merge-base origin/main HEAD)
git diff --name-status $BASE            # committed + staged + unstaged vs base
git ls-files --others --exclude-standard # untracked
```
Keep only added/modified lines (`git diff -U0 $BASE -- <file>`). Drop excluded paths.
Nothing reviewable → print `✅ PASS (no reviewable changes)` and stop.

### 2. Deterministic checks (fail fast)
For every package with changed files, run its checks ([gate.md §1](gate.md)).
Any non-zero exit → `⛔ BLOCKED` with the failing command and its last error lines.
Do NOT run the LLM passes on a tree that does not typecheck.

### 3. Route and review
Split changed files into buckets ([routing.md §2](routing.md)).
- **Small diff** (≤ 3 files, one bucket): review inline — load the bucket's skills yourself.
- **Otherwise:** spawn **one subagent per bucket, in parallel** (Agent tool). Each gets:
  its file list + added-line ranges, the bucket's skill paths (read their *Review checklist*
  sections), the touched package's `INSIGHTS.md`, and this output contract — a JSON array of
  `{file, line, severity, skill, rule, issue, fix}`, no prose.
- Always add the **cross-cutting** checks ([routing.md §3](routing.md)): contract drift between
  `server/` and `client/` vendor copies, `security` basics, `zod`/`typescript-expert` red flags.

### 4. Normalize and verify
- Map severities to CRITICAL / WARNING / INFO using the owning skill's checklist.
- Drop findings on lines with `// pr-self-review-ignore: <reason>` ([gate.md §3](gate.md)); count them.
- Findings on lines NOT in the diff → move to the **Legacy** section (never block).
- **Verify every CRITICAL:** one skeptic pass per finding — "try to refute this with the code".
  Not confirmed → downgrade to WARNING and say so in the report.

### 5. Verdict and report
- `verifiedCritical ≥ 1` → `⛔ BLOCKED — do not merge (N critical)`; otherwise `✅ PASS`.
- `PR_SELF_REVIEW_OVERRIDE="<reason>"` set in the environment → `✅ PASS (override: <reason>)`,
  criticals still listed ([gate.md §4](gate.md)).
- Print the report in the format of [gate.md §5](gate.md): verdict, checks run, skills used per
  bucket, findings grouped by severity with `file:line → fix`, legacy, suppressions.

## Rules for the agent running this skill
- Read-only: never edit, stage, commit or push while reviewing. Fixes happen after the report, on request.
- Report only what is in the code; cite `file:line`.
- Do not review excluded paths, even if a finding looks juicy — mention them as INFO at most.
