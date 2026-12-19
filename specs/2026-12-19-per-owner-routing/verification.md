# Verification: per-owner routing

Verdict: **PASS** (plan-verifier, range a6b2892..bf71fa3, branch `feat/per-owner-routing`).

## Checks (main session)
- server: typecheck OK, unit 1103/1103, integration 127/127 (Testcontainers Postgres).
- client: typecheck OK, 591/591.
- Architecture review: first pass FAIL (1 blocker, 1 major, 3 minors), fixed in e7d622b and 51d9a60; scoped re-review PASS.

## AC traceability
| AC | Tasks (commit) | Evidence |
|---|---|---|
| AC-1 work_owners setting | T1 e9b0855, T12 9b3fab9, C2 5831779 | platform.ts default []; settings-work-profile.it; SettingsWorkProfile test |
| AC-2 owner match | T3 1f6dea5 | work-profile/helpers.ts; helpers test (EC-1) |
| AC-2a fork parent, fail safe | T2 d38ddf3, T3, T5 7935561 | helpers classifyRepo; repos-fork-sync (5 tests) |
| AC-3 no restart | T3, T4a, T4b | settings read per call; llm-guard test |
| AC-4 empty list = today | T3, T4a, T4b | github-routing and service tests |
| AC-5 two secrets | T1, T4a 7f55cff | container githubTokenFor; github-routing |
| AC-6 API token by owner | T4a, T5, T7, T8, T11, T13 | `github(owner)` required; brief/intent/ci tests |
| AC-7/AC-8 clone and import | T4a, T5 | getToken by repo.owner; github-routing, repos-fork-sync |
| AC-9 clients per token | T4a | per-class cache + invalidate test |
| AC-10 work token field | T1, T12, C1 7dab3fe | settings-work-profile, SettingsApiKeys test, settings-models.it |
| AC-11 no fallback | T4a, T5, T11 | github-routing (names GITHUB_TOKEN_WORK) |
| AC-12/13 review mapping | T3, T4b d0931c5, T6 bbd2687 | llm-guard (0 openrouter calls), executor test |
| AC-14 feature mapping | T7 678b056, T8 8c2a33f | intent cheap, conventions review, brief cheap tests |
| AC-15 work model defaults | T1, T3, C2 | WORK_MODEL_DEFAULTS; SettingsWorkProfile |
| AC-16 guard | T4b, T6, T13 | llm-guard (violation before any call, embedder too) |
| AC-17 no Anthropic key | T4b, T8, T9 | llm-guard, brief, eval tests |
| AC-18 personal unchanged | T3, T4b | llm-guard personal case |
| AC-19 eval + estimate | T9 76b48ba, T10 d51d895, e7d622b | eval-work-profile, eval-estimate-work-profile |
| AC-20 CI export refused | T11 859382b | ci-work-profile (no writes) |
| AC-21 agents separately | T6 | executor: remap only on the openrouter agent |
| AC-22/23 run row and trace | T1, T2, T6-T9, C3 | migration 0019 (ADD COLUMN only); run.repo; brief meta; eval freezeConfig |
| AC-24 Work profile label | C3 bbcdefd | WorkProfileBadge in RunHistory and TraceBody |
| AC-25 no secrets leak | T4a, T12, T13 c1a4176 | work-profile-secrets (executor + brief, pass + fail) |
| AC-26 unit tests, no keys/network | T3, T4a, T4b, T13 | all mock-only; choke-point static test |

## Accepted deviations
- NF-4: besides the planned stub line in `ci-export-service.test.ts`, two existing tests changed shape only: `brief-service.test.ts` (workProfile fake in setup) and `settings-models.it.test.ts` (secrets-status now has `github_work`). No assertion changed meaning.
- AC-2a "show why": the fail-safe reason is shown in the review run's Live Log only; no test pins the reason suffix.
- Intent has no run row; its profile is in the Live Log line saved in the review trace (plan R3).

## Open minors (not blocking)
- Legacy eval runs queued before deploy have no frozen `source_repos`; the fallback reads active cases, so archived finding cases would route personal.
- A foreign issue ref is classified by its owner only (`forkCheck: 'not_fork'`); a personal fork of a work repo linked from a PR routes personal. Only what the personal token can read reaches the model.
- Legacy routes (pulls, polling, settings test-connection) carry a little new orchestration instead of a service method.
