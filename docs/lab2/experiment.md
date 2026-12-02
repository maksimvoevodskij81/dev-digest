# Lab 2 — control experiment: reviews without vs with skills

Date: 2026-12-02 · Model: `deepseek/deepseek-v4-flash` via OpenRouter · Agents created in the UI
with deliberately generic prompts (`docs/agent-prompts/`); the domain knowledge lives only in skills
(`docs/agent-skills/`). Each pair = same PR, same agent, skills unlinked → linked.

Experiment PRs (fork, not merged):
- **#5** `experiment/happy-path-tests` — new `parsePage()` with 4 branches, one happy-path test.
- **#6** `experiment/api-breaking-change` — `GET /pulls/:id/reviews` removed in favour of
  `GET /reviews?pull_id=`, response field `pr_id` → `pullId`, no alias / deprecation / version bump.

## Results

| PR | Agent | Skills | Findings | Prompt tokens in | Skills block |
|---|---|---|---|---|---|
| #5 | Test Quality Reviewer | none | **0** — approved ("happy path covered") | 2 617 | — |
| #5 | Test Quality Reviewer | untested-branches v1, missing-edge-cases, over-mocking, flaky-tests | **0** — model judged missing coverage "acceptable for a small utility" | 4 002 | 1 327 tok |
| #5 | Test Quality Reviewer | untested-branches **v2**, … | **11** (11/11 grounded): 4 uncovered branches (defaults, `page < 1` throw, clamp) + 7 missing edge cases (non-numeric, empty, negative, boundary `MAX_PAGE_SIZE` / `+1`) | 4 041 | 1 366 tok |
| #6 | API Contract Reviewer | none | **3**: 2 CRITICAL (`pr_id` → `pullId`; endpoint removed/moved) + 1 WARNING (stricter uuid query param) | 3 990 | — |
| #6 | API Contract Reviewer | breaking-change, response-schema, semver-discipline, deprecation-policy (imported) | **2 CRITICAL**, named per endpoint (`POST /pulls/:id/review` field rename; `GET /pulls/:id/reviews` removed → `GET /reviews?pull_id=`) | 5 218 | 1 173 tok |
| #6 | API Contract Reviewer | breaking-change, response-schema, semver-discipline **v2**, deprecation-policy **v2** | **4** (4/4 grounded): 3 CRITICAL — `GET /pulls/:id/reviews` removed, `pr_id` → `pullId`, **breaking changes without a major version bump** — + 1 WARNING **removed endpoint without deprecation** | 5 309 | 1 262 tok |

## What we learned
- **Test quality knowledge is not in the base model's defaults.** Without skills the agent approves a
  one-test PR. Skill v1 described the rule but left room for judgement; the cheap model used it.
  **v2 makes coverage a team standard** ("not a judgement call") → 0 → 11 grounded findings.
  The fix was one versioned skill edit (v1 → v2 visible in Skills → Versioning), not an agent change.
- **An obvious breaking change is caught even without skills** — removing an endpoint and renaming a
  field is generic reviewer knowledge. What the base model does NOT do is apply the team policy around it:
  with semver-discipline / deprecation-policy **v2** ("always a separate finding") the agent also reports
  the missing major version bump and the missing deprecation path → 3 → 4 findings, both policy findings new.
- **Skills cost tokens**: +1.2–1.4k tokens per run (shown as the skills block in the run trace).
- **Pitfall found on the way:** PRs synced by polling have no `pr_files` until the PR page is opened;
  a review started before that sends an **empty diff** and returns 0 findings. The first round of runs
  was discarded for this reason and repeated after opening both PRs.

Run ids (trace drawer): #5 none `202f491b`, v1 `ae82b3a8`, v2 `39382112`; #6 none `34df367b`, with v1 `8c8fb383`, with v2 `adc00b09`.
Total cost of all experiment runs: well under $0.01.
