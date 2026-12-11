# PR Brief - live demo log (T14)

Date: 2026-12-08. Repo `maksimvoevodskij81/dev-digest`, test PR #10
"fix(settings): skip null setting rows in rowsToSettings"
(https://github.com/maksimvoevodskij81/dev-digest/pull/10, internal id `080acc1b-3679-4c13-aa97-837e3a54162c`).
Facts available: Intent (saved), Blast radius (2 callers, 3 endpoints). Not available: attached specs, linked issue.

## 1. GET before generation - no model call
`GET /pulls/080acc1b-.../brief` -> `{"brief":null,"meta":null,"current_head_sha":"367678a...","stale":false}`.

## 2. Model setting `risk_brief` = openrouter / deepseek/deepseek-v4-flash
`POST /pulls/080acc1b-.../brief` -> brief returned, `meta.attempts: 2`. API log:
```
brief: attempt 1/3 invalid   tokensIn: 770   tokensOut: 2000
brief: attempt 2/3 valid     tokensIn: 1206  tokensOut: 1774
brief: generated             calls: 1  attempts: 2  inputTokens: 631  maxRequestTokens: 1039  costUsd: 0.000580664
```
Why attempt 1 failed: deepseek-v4-flash is a reasoning model; its hidden reasoning tokens count
against the 2 000 output cap (checked directly on OpenRouter: 247 of 369 completion tokens were
reasoning on a small prompt; with `reasoning.enabled=false` 0). On the brief prompt the reasoning
used the whole cap, the JSON was cut, and the validation-only repair ran. Still one
`completeStructured` call; every request stayed under the 8 000-token budget (max 1 039).

## 3. Model setting `risk_brief` = openrouter / openai/gpt-4.1-mini (Settings change, no code change)
`POST` (regenerate) -> brief returned, `meta.attempts: 1`. API log:
```
brief: attempt 1/3 valid     tokensOut: 187
brief: generated             calls: 1  attempts: 1  maxRequestTokens: 631  costUsd: 0.0006064
```
`meta`: `provider: openrouter`, `model: openai/gpt-4.1-mini`, `input_tokens: 631`, `budget_tokens: 8000`,
`missing: [specs, linked_issue]`, `truncated: []`, `dropped: 0/0/0`.

## 4. GET after generation - from cache, no model call
`GET` returns the same brief with `stale: false`; no new `brief:` log line.

## 5. UI (browser)
- Overview shows **PR BRIEF** first: summary, "Generated without: attached specs, linked issue",
  Risk areas (1, Medium, `server/src/modules/settings/helpers.ts`), Review focus
  `server/src/modules/settings/helpers.ts:6 - ...`, then the Intent and Blast radius cards.
- Clicking the focus item navigates to `?tab=diff&file=server%2Fsrc%2Fmodules%2Fsettings%2Fhelpers.ts&line=6`;
  Files changed opens with the Core group expanded on `helpers.ts`, line 6 in view.

## Pending
- Demo video (1-3 min) following "Як перевірити".

Total model cost of this demo: about $0.0012 (two generations).

## 6. Specs in the brief (2026-12-09, after #11 merged)
`docs/architecture/module-boundaries.md` attached to General Reviewer (Project Context). `POST` brief on test PR #14
(direct DB query in `reviews/routes.ts`) -> `attempts: 1`, `missing: [linked_issue]` (specs are no longer missing).
Summary: "... The change violates the module boundary MB-1 by accessing the database directly in the route file."
