# Demo: Lab 2 + Homework 2 — Skills, Conventions Extractor (DevDigest)

Scenario for the `demo-video` skill (`/demo-video docs/demos/lab-l02-skills.md`). Each `## Video N`
becomes `demo/lab-l02-skills/0N-<name>.mp4` (git-ignored). `Caption:` lines appear on screen.
Steps marked **(changes data)** change the dev DB. `**Status:**` lines are written by `scripts/mark.mjs`.

- **Video 1 is the required homework demo (1–3 min)** — it follows the homework's «Як перевірити» exactly.
- **Video 2 is optional** — lab-only checks (create/edit/version a skill, safe import, the control experiment),
  for the mentor's "add a separate video" option.

Common setup: stack running, 1440×900, dark theme. Repo `maksimvoevodskij81/dev-digest`
(id `779f2377-74df-456f-87cd-6937f7aa6367`), PR #6 (`fa7991ef-77dc-4ff9-a98a-ba653d4ad7c9`).
Settings → Models → Conventions = `openrouter / deepseek/deepseek-v4-flash`.

---

## Video 1 — Conventions Extractor → skill → agent → review (homework «Як перевірити»)

**Status:** ✅ recorded 2026-12-02 · [01-conventions-to-review.mp4](..\..\demo\lab-l02-skills\01-conventions-to-review.mp4) · 74 s

**Preconditions:** no conventions and no scan for the repo (fresh empty state); no skill named
`repo-conventions`; General Reviewer has no linked skills; PR #6 files loaded.
**Changes data:** one scan, 2 accepted + 1 rejected conventions, skill `repo-conventions` (v1),
linked to General Reviewer, one review run on PR #6 (≈ $0.002 in total).

1. Open `/repos/779f2377-74df-456f-87cd-6937f7aa6367/conventions`.
   Caption: Conventions Extractor — find the team's house rules in the code and turn them into a skill
2. Click **Run extraction** **(changes data)**.
   Caption: Code picks the files (configs + top-12 ranked by repo-intel); the model is called once
3. *(off camera)* Wait until the list appears (≈ 20–40 s).
4. Hold on the header and the first card: rule, category, evidence `file:lines`, snippet, confidence.
   Caption: Every candidate carries evidence from real code — code verified it before saving
5. Click **Accept** on the first card and on the second card, **Reject** on the third card **(changes data)**.
   Caption: Accept two, reject one — the counter shows "2 of N accepted"
6. Click **Create skill**. Hold on the modal body.
   Caption: The skill is built from the accepted rules only — editable before saving
7. Click **Create skill** in the modal **(changes data)**, then **Open Skills**, then the **repo-conventions** card.
   Caption: repo-conventions: type convention, source Extracted — the rejected rule is not in it
8. Open `/agents`, click **General Reviewer**, then the **Skills** tab. Turn on **repo-conventions** **(changes data)**.
   Caption: Link the skill to an agent in its Skills tab
9. Open `/repos/779f2377-74df-456f-87cd-6937f7aa6367/pulls/6`. Click **Run Review**, then **General Reviewer** **(changes data)**.
10. *(off camera)* Wait until the run finishes (≈ 10–30 s).
11. Click **Agent runs**, open the newest run's trace, expand **Prompt assembly**.
    Caption: The run trace shows the skills block — repo-conventions and its token cost
12. Hold on the skills block.
    Caption: Why does code, not the model, pick the files? Deterministic, cheap, auditable input — evidence we can check

## Video 2 — Lab: skills are versioned, imported safely, and change the review (optional)

**Status:** ✅ recorded 2026-12-02 · [02-lab-skills.mp4](..\..\demo\lab-l02-skills\02-lab-skills.mp4) · 63 s

**Preconditions:** `untested-branches` has v1 and v2; file `demo/lab-l02-skills/assets/error-path-tests.zip`;
no skill `error-path-tests`; PR #5 runs `202f491b…` (no skills, 0) and `39382112…` (skills, 11);
PR #6 runs `34df367b…` (no skills, 3) and `adc00b09…` (skills v2, 4).
**Changes data:** adds the imported skill `error-path-tests`.

1. Open `/skills`.
   Caption: Skills Lab — reusable markdown rules with type, on/off, version and how many agents use them
2. Click **Add Skill**, **Import from file**, upload `demo/lab-l02-skills/assets/error-path-tests.zip`.
   Caption: Import is preview-first: only SKILL.md is read — the shell script is listed as ignored, never run
3. Click **Save skill** **(changes data)**.
4. Open `/skills/b75b76f9-8c23-4cd2-833d-408e59c3fd69?tab=versioning`, click **Diff** on **v1**.
   Caption: Every body change is a version — Diff and Restore
5. Open `/repos/779f2377-74df-456f-87cd-6937f7aa6367/pulls/5?tab=runs&trace=202f491b-17fb-455a-a8d4-c15ea0391cc8`.
   Caption: Test Quality Reviewer on a PR with one happy-path test — without skills: 0 findings
6. Open `/repos/779f2377-74df-456f-87cd-6937f7aa6367/pulls/5?tab=runs&trace=39382112-02ff-4f5a-9ecb-6623469a44a0`, expand **Prompt assembly**.
   Caption: Same PR with 4 skills: 11 grounded findings; each skill is its own block with its token cost
7. Open `/repos/779f2377-74df-456f-87cd-6937f7aa6367/pulls/6?tab=runs&trace=adc00b09-57a1-4b05-a7ba-1dc012da2a4b`.
   Caption: API Contract Reviewer with skills: + no major version bump, + removed without deprecation

**Note:** `pr-self-review` (manual, no push hook) runs in the terminal — its report goes into the PR description.
