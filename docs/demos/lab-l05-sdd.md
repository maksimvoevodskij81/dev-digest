<!-- generated from: docs/lab5/hw5-text.md («Як перевірити», P1), specs/2026-12-08-pr-brief/spec.md, client/messages/en/brief.json, live page snapshot | 2026-12-09 -->
# Demo: Lab 5 + Homework 5 — PR Brief (DevDigest)

Scenario for the `demo-video` skill (`/demo-video docs/demos/lab-l05-sdd.md`). Each `## Video N`
becomes `demo/lab-l05-sdd/0N-<name>.mp4` (git-ignored). `Caption:` lines appear on screen.

Common setup: stack running (web http://localhost:3000, API http://localhost:3001), 1440×900, dark theme.
Repo `maksimvoevodskij81/dev-digest` (id `b76d5ae5-563f-4f15-9ab9-3090bad9785a`).
Settings: `risk_brief` = openrouter / `openai/gpt-4.1-mini`.

---

## Video 1 — PR Brief: what to look at first in this PR

**Status:** ✅ recorded 2026-12-09 · [01-pr-brief.mp4](../../demo/lab-l05-sdd/01-pr-brief.mp4) · 86 s

Follows the homework «Як перевірити» (Generate → brief → Review focus → Files changed) plus the P1 reload check.

**Preconditions:** PR #1 "feat(agents): add lightweight agent summary endpoint" (`/repos/b76d5ae5-563f-4f15-9ab9-3090bad9785a/pulls/1`)
has no brief yet, has a saved Intent and a Blast radius; General Reviewer has
`docs/architecture/module-boundaries.md` attached (Project Context), so the brief gets attached specs.
**Changes data:** one brief generation for PR #1 (one model call, < $0.001).

1. Open PR #1. Overview shows the PR Brief card with the **Generate** button.
   Caption: PR #1 adds an agent summary endpoint. No brief yet: opening the page never calls the model
2. Click **Generate** **(changes data)**. *(off camera: wait for "Risk areas")*
   Caption: One model call over facts only: Intent, Blast radius, hunk headers, attached specs
3. Hold on the summary and **Risk areas** (title, severity, file).
   Caption: Summary says what the PR does and why; each risk names a file from this PR
4. Scroll to **Review focus**.
   Caption: Review focus: file:line and the reason to look there first
5. Reload the page. The brief appears at once, with **Regenerate**.
   Caption: After reload the brief is back at once: cached per head SHA, no new model call
6. Click the Review focus item `server/src/modules/reviews/routes.ts:…`. Files changed opens on that file and line.
   Caption: One click opens Files changed on that exact file and line

## Video 2 — Project Context: attach repo docs to agents and skills (lab)

**Status:** ✅ recorded 2026-12-09 · [02-project-context.mp4](../../demo/lab-l05-sdd/02-project-context.mp4) · 100 s

Added after the mentor review (the lab's Project Context part was missing from the video).

**Preconditions:** repo `maksimvoevodskij81/dev-digest` synced on `main` with `docs/architecture/module-boundaries.md` (#11);
skill `server-layering` exists; PR #14 (direct DB query in `reviews/routes.ts`) has a General Reviewer run with the doc attached.
**Changes data:** attaches the doc to Security Reviewer and to the skill `server-layering`.

1. Project Context page: every Markdown doc of the synced repo with its token count; search "module", open the doc preview.
2. Attach it to **Security Reviewer** and, on the Skills tab of the panel, to the skill **server-layering** (only the path is stored, no version bump).
3. Agent → Context tab (repo switched to dev-digest): the doc is checked, "1 selected · 221 tokens total".
4. Skill editor → "Project context to use": the same doc is checked.
5. PR #14 → Agent runs: the CRITICAL finding cites rule MB-1 from `module-boundaries.md`; the run trace lists the doc (221 tokens) with its exact text — no extra model call.

## Video 3 — Lab + homework in one recording, per the mentor checklist (2:59)

**Status:** ✅ recorded 2026-12-09 · [l05-lab-and-hw.mp4](../../demo/lab-l05-sdd/l05-lab-and-hw.mp4) · 179 s (Project Context part 140 s + Video 1, sped up x1.26)

Mentor checklist (2026-12-09): (1) Project Context page, file content on the right, **Used by 0 → 1 → 2 agents**;
(2) a run on a PR with the log line about attached context files and the docs in the prompt trace;
(3) a skill with **2 files** linked to an agent with **1 own file → 3 files** in the run; (4) the PR Brief card.

**Preconditions:** `module-boundaries.md`, `server/docs/README.md`, `reviewer-core/docs/README.md` attached to nobody;
skill `server-layering` not linked to Security Reviewer.
**Changes data:** attaches the MB doc to Security + Performance Reviewer, two READMEs to `server-layering`, links the skill
to Security Reviewer, runs Security Reviewer on PR #14 (one model call).

Result on camera: run log `project context: 3 attached, 0 skipped (260 tokens)`, `skills: server-layering@v1`;
trace "Specs read": module-boundaries.md 221 · reviewer-core/docs/README.md 20 · server/docs/README.md 19 tokens.
