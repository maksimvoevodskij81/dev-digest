# Demo: L07 homework — Multi-Agent Review and Export to CI

Scenario for the `demo-video` skill (`/demo-video docs/demos/hw-l07.md`). Each `## Video N`
section becomes one file in `demo/hw-l07/` (git-ignored): `0N-<name>.mp4`. Lines starting
`Caption:` appear on screen. Steps marked **(changes data)** change the dev DB. The
`**Status:**` line under each video is written by the skill (`scripts/mark.mjs`).

Common setup: stack running on `main` (PRs #18, #19, #22 merged), 1440×900, dark theme,
repo `maksimvoevodskij81/dev-digest` selected. Target length: 1–2 min per video.

---

## Video 1 — Multi-Agent Review: three reviewers, one run, live statuses

**Status:** ✅ recorded 2026-12-17 · [01-multi-agent-run.mp4](../../demo/hw-l07/01-multi-agent-run.mp4) · 64 s

**Preconditions:** repo `maksimvoevodskij81/dev-digest` with PR #3 "feat(reviews): share a review to an external webhook" (diff loaded); enabled agents Security Reviewer, General Reviewer, Performance Reviewer.
**Changes data:** one new multi-agent run (3 `agent_runs`, 3 reviews) on PR #3; real LLM calls (Anthropic for Security/General, OpenRouter for Performance).

1. Open `/repos/<repoId>/pulls/3`.
   Caption: One PR. Three specialised reviewers should look at it at the same time.
2. Click **Pick agents to run**. Tick Security Reviewer, General Reviewer and Performance Reviewer.
   Caption: Pick exactly the reviewers you want, not just "one" or "all".
3. Click **Configure run**. Hold on the estimate (duration, cost, number of agents).
   Caption: Before spending money: time and cost estimated from each agent's past runs.
4. Click **Run multi-agent review (3)** **(changes data)**. The results page opens in **Columns**.
   Caption: Agents run in parallel, up to 3 at a time. Each column shows its live status.
5. Hold while statuses move from Queued / Running to Done (up to ~60 s, on camera if short).
   Caption: Live statuses over SSE: no page reload, one failure does not stop the others.
6. Click **View trace** on one column.
   Caption: The trace explains tokens, cost and which findings the grounding gate dropped.

## Video 2 — Multi-Agent Review: grouped findings and disagreements

**Status:** ✅ recorded 2026-12-17 · [02-grouped-findings.mp4](../../demo/hw-l07/02-grouped-findings.mp4) · 36 s

**Preconditions:** the finished multi-agent run from Video 1.
**Changes data:** nothing.

1. Open the results page of the run from Video 1.
   Caption: Three agents often find the same bug. Here it is grouped, not repeated.
2. Scroll to a finding group with two or more agents. Hold on the agent names.
   Caption: One group, every original finding kept, and who found it.
3. Scroll to **Where agents disagree**. Expand one place: one agent flagged it, another shows "did not flag".
   Caption: Where reviewers disagree is where a human should look first.
4. Toggle **Show only conflicts**.
   Caption: One click hides the places where all agents agree.
5. Switch **View mode** to **Tabs + detail**. Open one finding.
   Caption: Per-agent tabs; the detail shows confidence, suggested fix, Accept / Dismiss.

## Video 3 — Export to CI: the reviewer runs in GitHub Actions

**Status:** ✅ recorded 2026-12-17 · [03-export-to-ci.mp4](../../demo/hw-l07/03-export-to-ci.mp4) · 72 s

**Preconditions:** agents Performance Reviewer (OpenRouter) and Security Reviewer (Anthropic); two ingested CI runs for PR #21 in `maksimvoevodskij81/dev-digest` (one with 1 critical finding, one with no findings).
**Changes data:** nothing (the wizard is not installed again; Open PR is not clicked).
**Not filmed:** "Open PR" in the wizard — the install PR #20 already exists from the T15 test.

1. Open `/agents/<Security Reviewer id>` and click the **CI** tab, then **Export to CI**.
   Caption: CI runs only on OpenRouter. An agent on another provider is refused, with a reason.
2. Close the wizard. Open `/agents/<Performance Reviewer id>`, **CI** tab, **Export to CI**.
   Caption: Same engine as locally, now on every pull request.
3. **Target**: GitHub Actions is selected; CircleCI, Jenkins, Generic CLI show "Not available yet". Click **Continue**.
   Caption: One target that really works; the others are honest placeholders.
4. **Preview**: hold on the workflow file (permissions, `pull_request`, SHA-pinned actions). Click **Continue**.
   Caption: Least privilege: contents read, pull-requests write, no pull_request_target.
5. **Configure**: triggers `opened`, `synchronize`; **Post results as** GitHub review. Click **Continue**.
   Caption: You choose the events and how results are posted.
6. **Install**: hold on the card with **Open PR** / **Download zip**. Close the wizard.
   Caption: Install opens a PR on devdigest/ci, never a direct write to main.
7. Open `/ci-runs`. Click **Refresh**.
   Caption: The studio pulls results from GitHub Actions and checks repo, run and commit SHA.
8. Hold on the two runs of PR #21: 1 finding (critical) and No findings. Hover **Open in GitHub Actions**.
   Caption: Every CI run is linked to its PR, commit and Actions job.

## Video 4 — The reviewer on GitHub: review comment and red check

**Status:** ✅ recorded 2026-12-17 · [04-github-review.mp4](../../demo/hw-l07/04-github-review.mp4) · 36 s

**Preconditions:** PR https://github.com/maksimvoevodskij81/dev-digest/pull/21 is open, with the bot review and the two runs.
**Changes data:** nothing.

1. Open https://github.com/maksimvoevodskij81/dev-digest/pull/21.
   Caption: A test PR with an N+1 query, reviewed by the exported agent in GitHub Actions.
2. Scroll to the bot review with the inline comment.
   Caption: The agent posts its finding as a GitHub review, on the exact line.
3. Open the **Checks** tab. Hold on the red run, then the green run after the fix.
   Caption: CRITICAL turns the required check red; after the fix it is green and merge is allowed.
