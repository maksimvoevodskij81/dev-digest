# Eval Pipeline - live demo log (T22)

Date: 2026-12-09. Agent **General Reviewer** (`openrouter / deepseek/deepseek-v4-flash`), repo `maksimvoevodskij81/dev-digest`.
Video: `docs/demos/hw-l06-eval-pipeline.md` (2:03). Compare screenshot: [`compare-v5-v6.png`](compare-v5-v6.png).

## Curated dataset (AC-69): 10 active cases
| Case | Source | Expectation |
|---|---|---|
| n-plus-one-activity | finding PR #2 (accepted) | must_find `pulls/routes.ts:330-355` |
| unbounded-prs-query | finding PR #2 (accepted) | must_find `pulls/routes.ts:336-339` |
| ssrf-webhook-share | finding PR #3 (accepted) | must_find `reviews/routes.ts:170-184` |
| server-side-request-forgery-ssrf-via-user-controlled-webhook | finding PR #3 (accepted, created on camera) | must_find |
| route-queries-db-mb1 | finding PR #14 (accepted) | must_find `reviews/routes.ts:6-31` |
| no-dto-suggestion-is-noise | finding PR #1 (**dismissed** → confirmed draft) | must_not_flag `agents/routes.ts:179-191` |
| hardcoded-stripe-key | manual (Case Editor) | must_find `src/config.ts:13` |
| sql-injection-discount | manual | must_find `src/discount.ts:4` |
| doc-comment-is-not-a-bug | manual | must_not_flag `src/retry.ts:1-4` |
| clean-rename-no-findings | manual | strict, no expectations |

6 must_find cases from 5 PRs, 2 must_not_flag cases, 1 strict empty case.
On the way, AC-10 rejected 2 old PR #1 findings that point to `sandbox/discount.ts`, a file not in that PR's diff
(model hallucination in an old review) - they never became gold data.

## Sensitivity test (AC-70): baseline → changed prompt → bad prompt
| Run (UTC) | Prompt | Dataset | Trials | Recall | Precision | Grounding | FP | Cases | Cost |
|---|---|---|---|---|---|---|---|---|---|
| 15:23 | **v2 baseline** | 9 | 2 | 0.92 | 1.00 | 1.00 | 0 | 8/9 | n/a (1 timeout) |
| 15:39 | v3 changed ("also report docs/naming as SUGGESTION") | 9 | 2 | 1.00 | 1.00 | 1.00 | 0 | 9/9 | $0.0079 |
| 15:45 | **v4 bad** ("review only CSS") | 9 | 2 | **0.08** | 1.00 | 1.00 | 0 | 3/9 | $0.0018 |
| 18:40 | **v5 changed** ("flag EVERY comment block and DTO-less handler as WARNING") | 9 | 2 | 0.75 | **0.86** | 0.96 | 2 | 4/9 | n/a (2 timeouts) |
| 19:16 | v5 (after the on-camera case) | 10 | 1 | 1.00 | 0.93 | 1.00 | 1 | 9/10 | $0.0063 |
| 19:22 | v5 (video run A) | 12 | 1 | 0.71 | 0.80 | 1.00 | 2 | 6/10 | n/a (timeout) |
| 19:45 | **v6 = v2 promoted back** (video run B) | 12 | 1 | **1.00** | **1.00** | 1.00 | 0 | **10/10** | $0.0036 |

- **Bad prompt:** recall 0.92 → 0.08 (−0.84 ≥ the required −0.20).
- **Changed prompt:** v3 (soft wording) moved no scored metric - more findings (18 → 31 citations), but none on the
  labelled lines (spec limitation S3: unlabelled findings are invisible). v5 (targeted) produced false positives on the
  two `must_not_flag` cases → precision 1.00 → 0.86 / 0.80. So a prompt change does move a metric when the dataset has
  labels where the change acts.
- **Promote** (compare v2 vs v5 → Promote v2) restored the prompt as agent version 6; the next run went back to 10/10.
- `deepseek-v4-flash` is a reasoning model: ~40 s per execution and a few 120 s timeouts (stored as `error: timeout`,
  run `partial`, run cost null - AC-31, AC-40). A non-reasoning model would make the series faster and less noisy.
- AC-33a seen live: the Mac restarted during a run; on boot the reaper marked it `failed` with
  `interrupted (server restart)`.

Total model cost of all eval runs above: about $0.03.

## Minor found in the demo
- The Compare cost card rounds to 2 decimals, so a $0.0036 run shows as `0.00` (the run table shows `$0.00` too).
