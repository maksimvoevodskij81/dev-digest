# Per-owner routing (work profile) - Spec
Status: approved          Date: 2026-12-19          Source: owner request + approved design (caller brief, 2026-12-19); code read on branch `feat/per-owner-routing`

## Problem & goals
The owner reviews two kinds of repos with one studio. Work repos (GitHub owner `SkillsTown`) must
use the company Anthropic key and a work fine-grained GitHub token, and work code must never reach
any other LLM provider. Personal repos use OpenRouter and a personal token. Today there is one
`GITHUB_TOKEN` for every owner (a fine-grained token covers one owner, so the other owner gets 403),
and the LLM provider comes only from the agent or feature setting. The intent step defaults to
OpenRouter DeepSeek, so work PR titles, bodies and file names already leak to a non-Anthropic provider.

- G1 Pick the GitHub token by repo owner, for API calls and for clone/fetch, with no manual token swap.
- G2 For a work repo, send every LLM call only to Anthropic; map non-Anthropic choices to configurable work defaults.
- G3 Make a leak impossible by construction: resolving a non-Anthropic provider for a work repo fails loudly, never silently.
- G4 Show in each run and trace which provider ran and that the work profile applied.
- G5 Stay additive and back-compatible: with no work owners configured, behaviour is exactly today's.

## Non-goals
- Per-repo (instead of per-owner) routing; more than two profiles; a third token.
- Any change to personal-repo routing, to agent configuration stored in the DB, or to agent defaults.
- Running CI (agent-runner / GitHub Actions) with Anthropic. The runner stays OpenRouter-only.
- Changes to Mason or `mcp-server` (they call the studio; routing happens inside the studio).
- Data classification of content that has no repo link (manual eval cases, pasted text) beyond AC-19.
- Retro-scrubbing data already sent to DeepSeek/OpenRouter before this feature.
- Multi-user / per-user tokens; secrets stay in the existing local secrets store.

## User stories
- US-1 As the owner I can list my work GitHub owners once in Settings, so that the studio knows which repos are work repos.
- US-2 As the owner I can store a work GitHub token next to my personal one, so that work and personal repos both sync, clone and get comments without swapping tokens.
- US-3 As the owner I can review a work PR with any agent and know that every LLM call went to Anthropic, so that I keep the company data rule.
- US-4 As the owner I can choose which Claude models replace non-Anthropic choices on work repos, so that I control quality and cost.
- US-5 As the owner I can see on a run and its trace which provider/model actually ran and whether the work profile applied (and what it replaced), so that I can prove where the code went.
- US-6 As the owner I get a clear error, not a silent fallback, when a work repo is missing its token or its Anthropic key, so that nothing leaks and I know what to fix.
- US-7 As the owner with no work owners configured I see no change at all, so that the feature is safe to ship.

## Acceptance criteria (EARS)
Terms: *work owner* = an entry of the `work_owners` setting. *Work repo* = a repo whose GitHub owner
equals a work owner, compared trimmed and case-insensitive. *Personal repo* = any other repo.
*Work context* = any operation whose data comes from a work repo (its PRs, diffs, files, findings,
eval cases sourced from it).

Settings and classification
- AC-1 The studio shall store a non-secret workspace setting `work_owners` (list of GitHub owner names, default empty) that the owner can read and edit in Settings. (US-1)
- AC-2 The studio shall classify a repo as work when its owner matches any `work_owners` entry ignoring case and surrounding whitespace (`skillstown`, `SkillsTown`, ` SKILLSTOWN ` all match `SkillsTown`), and as personal otherwise. (US-1)
- AC-2a When a repo is a GitHub fork whose parent owner matches `work_owners`, the studio shall treat it as work for LLM routing (AC-12..AC-16) while its GitHub token is still chosen by its own owner (AC-5); the parent owner is read from GitHub when the repo is imported or synced. If the fork parent cannot be determined, the studio shall treat the repo as work for LLM routing (fail safe) and show why. (owner decision 2026-12-19) (US-1, US-3)
- AC-3 When `work_owners` is saved, the studio shall apply the new classification to the next GitHub call, clone/fetch and LLM resolution without a server restart. (US-1)
- AC-4 While `work_owners` is empty, the studio shall use the same token (`GITHUB_TOKEN`) and the same provider/model resolution as before this feature for every repo, and shall ignore any stored work token and work model defaults. (US-7)

GitHub token by owner
- AC-5 The studio shall keep the secret `GITHUB_TOKEN` as the token for personal repos (and for all repos while AC-4 holds), and shall add a second secret `GITHUB_TOKEN_WORK` used only for work repos. (US-2)
- AC-6 When the studio makes a GitHub API call for a repo (sync, poll, PR detail, files, comments, intent/brief context, CI export, CI ingest, actions), it shall authenticate with the token chosen by that repo's owner per AC-5. (US-2)
- AC-7 When the studio clones or fetches a repo, it shall authenticate with the token chosen by that repo's owner per AC-5. (US-2)
- AC-8 When a repo is imported by URL, the studio shall choose the token by the owner in that URL before the repo exists in the DB. (US-2)
- AC-9 The studio shall keep authenticated GitHub clients separate per token, so that a client built with one token is never reused for a repo of the other class; when either token is changed in Settings, the next call shall use the new token. (US-2)
- AC-10 Settings -> API keys shall show a second GitHub token field ("GitHub token (work)") with the same save and "Test connection" behaviour as the existing field; neither field shall ever display a stored key value. (US-2)
- AC-11 If a GitHub call or clone/fetch is needed for a work repo and `GITHUB_TOKEN_WORK` is not set, then the studio shall fail that operation with a configuration error that names the missing secret `GITHUB_TOKEN_WORK` and shall not try `GITHUB_TOKEN` instead. (US-6)

LLM routing for work repos
- AC-12 When a review agent runs in a work context and the agent's provider is `anthropic`, the studio shall run it with the agent's own model. (US-3)
- AC-13 When a review agent runs in a work context and the agent's provider is not `anthropic`, the studio shall run it on `anthropic` with the work review default model (initial value `claude-sonnet-5-5`). (US-3, US-4)
- AC-14 When a per-PR or per-repo system feature (PR intent, PR risk brief, and any other feature resolved from the feature-model setting) runs in a work context, the studio shall use the feature's configured model if its provider is `anthropic`, and otherwise `anthropic` with the work cheap default model (initial value `claude-haiku-5-5`); conventions extraction (heavier, rare) uses the work review default (`claude-sonnet-5-5`) instead (owner decision 2026-12-19). (US-3, US-4)
- AC-15 The studio shall store two work model defaults (`review` and `cheap`, each a Claude model id) as non-secret settings with the initial values from AC-13 and AC-14, editable in Settings, offering only Anthropic models. (US-4)
- AC-16 If, in a work context, any code path resolves an LLM provider other than `anthropic` (including the embeddings provider), then the studio shall throw a distinct work-profile violation error before any request is sent, and the run or feature shall end as failed with that error visible to the user. (US-3)
- AC-17 If an LLM call is needed in a work context and `ANTHROPIC_API_KEY` is not set, then the studio shall fail with a configuration error that names `ANTHROPIC_API_KEY` and says the repo is a work repo, and shall not fall back to any other provider. (US-6)
- AC-18 While a repo is personal, the studio shall resolve provider and model exactly as configured today (agent setting, feature-model setting, built-in defaults). (US-7)
- AC-19 When an eval run, an eval batch, or a run-cost estimate covers at least one eval case whose source repo (`source.repo`) is a work repo, the studio shall treat the whole run/estimate as a work context (AC-12..AC-17), and the estimate shall price the effective model, not the configured one. Cases with no source repo (manual) are personal. (US-3, US-5)
- AC-20 When the CI export wizard is opened or submitted for a work repo, the studio shall refuse the export with a clear message that CI runs use OpenRouter and are not allowed for work repos, and shall create no branch, file, PR or installation. (US-3)
- AC-21 When a multi-agent review runs on a work repo, the studio shall apply AC-12..AC-17 to each agent separately. (US-3)

Visibility
- AC-22 When a run (review agent, intent, brief, eval execution) finishes or fails in a work context, its trace config and its run-history row shall show the effective provider and model, a profile value `work`, and, when mapping happened, the originally configured provider and model. (US-5)
- AC-23 While a run is personal, its trace and run row shall show `personal` (or no profile field on runs created before this feature) and no remap. (US-5)
- AC-24 The PR page and the run trace view shall show a visible "Work profile" label for runs with profile `work`, and the remap ("configured X -> ran Y") when present, with text from the message files and readable by screen readers. (US-5)

Security
- AC-25 The studio shall never write either GitHub token or `ANTHROPIC_API_KEY` to logs, traces, run rows, error messages or API responses; error messages name the secret, not its value. (US-2, US-6)
- AC-26 The work-profile guard (AC-16), the owner match (AC-2, AC-2a), the token choice (AC-5, AC-11) and the model mapping (AC-12..AC-14) shall each be covered by unit tests that run without real keys or network. (US-3, US-6)

## Edge cases
- EC-1 Mixed-case owner (`skillstown/api` stored, `SkillsTown` configured) -> AC-2
- EC-2 Fork of a work repo owned by a personal account (`maksimvoevodskij81/api-fork`) -> personal token by its owner (AC-5), but work profile for LLM routing because its fork parent is a work owner (AC-2a), so work code never reaches OpenRouter.
- EC-3 `GITHUB_TOKEN_WORK` missing while `work_owners` is set -> AC-11 (one-time migration: the owner moves today's work token from `GITHUB_TOKEN` into the work slot and puts the personal token in `GITHUB_TOKEN`)
- EC-4 `ANTHROPIC_API_KEY` missing for a work repo -> AC-17
- EC-5 `work_owners` set, `GITHUB_TOKEN` missing, personal repo -> same error as today ("GITHUB_TOKEN is not configured") -> AC-6, AC-4
- EC-6 Owner edits `work_owners` while a run is in progress -> the run keeps the profile it started with; the next run uses the new list -> AC-3, AC-22
- EC-7 Intent step default (OpenRouter DeepSeek) on a work PR -> mapped to the cheap default -> AC-14
- EC-8 Agent configured on `openai` or `openrouter` in a work multi-agent review -> AC-13, AC-21
- EC-9 Eval run mixing work and personal cases -> whole run is work -> AC-19
- EC-10 Eval run-cost estimate for an agent on OpenRouter with work cases -> estimate shows the Claude price -> AC-19
- EC-11 CI export wizard on a work repo -> AC-20
- EC-12 CI ingest (pulling CI results from GitHub) for a work repo -> uses the work token, no LLM call -> AC-6
- EC-13 Embeddings enabled (`EMBEDDINGS_ENABLED=true`, OpenAI) and a work context asks for an embedder -> AC-16 (today no module calls the embedder; the guard covers future callers)
- EC-14 A future code path resolves an LLM without passing any repo context -> accepted: no handling beyond AC-16 for known paths; the planner must list every LLM and GitHub call site and give each one a repo context
- EC-15 Both tokens are the same value -> works, no warning -> accepted: no handling
- EC-16 `work_owners` contains duplicates or blank entries -> blanks ignored, duplicates harmless -> AC-2
- EC-17 Settings "Test connection" for the work token -> AC-10
- EC-18 Old runs and traces without a profile field -> shown as before -> AC-23
- EC-19 Anthropic returns an error (rate limit, 5xx) for a work run -> the run fails as today; no retry on another provider -> AC-17, AC-16
- EC-20 Price book loads OpenRouter model list (no repo data sent) -> accepted: no handling (no code leaves the machine)

## Inputs & provenance
| Input | Source | When missing |
|---|---|---|
| `work_owners` | workspace settings (non-secret, Settings page) | empty list -> AC-4 (today's behaviour) |
| Work model defaults `review`, `cheap` | workspace settings (non-secret) | built-in `claude-sonnet-5-5` / `claude-haiku-5-5` |
| Repo owner | repos table `owner`; for import, the owner in the GitHub URL; for eval cases, `source.repo` | eval case with null repo -> personal (AC-19) |
| `GITHUB_TOKEN` | local secrets store / env (`GITHUB_TOKEN`, `GITHUB_PAT`) | config error, as today |
| `GITHUB_TOKEN_WORK` | local secrets store / env, Settings -> API keys | work repo -> AC-11 |
| `ANTHROPIC_API_KEY` | local secrets store / env (company key) | work repo -> AC-17 |
| Agent provider/model | agents table | as today |
| Feature provider/model | settings `feature_models`, else built-in default | as today |

## Cross-module interactions
```mermaid
sequenceDiagram
  participant Caller as Review / Intent / Brief / Conventions / Eval / CI / Pulls / Polling
  participant Profile as Profile resolution (work_owners)
  participant Route as LLM + GitHub routing
  participant Sec as Secrets store
  participant LLM as Anthropic / OpenRouter / OpenAI
  participant GH as GitHub (API + git)
  Caller->>Profile: repo owner (or eval case source repo)
  Profile-->>Caller: profile = work | personal
  Caller->>Route: GitHub client for owner
  Route->>Sec: GITHUB_TOKEN_WORK or GITHUB_TOKEN
  Route-->>Caller: client (cached per token) or config error
  Caller->>Route: LLM for (profile, configured provider/model, kind=review|cheap)
  alt work and provider != anthropic
    Route-->>Caller: anthropic + work default (remapped_from = configured)
  end
  Route->>Route: guard - work and effective provider != anthropic => throw
  Route-->>Caller: provider handle or error
  Caller->>LLM: request (only Anthropic when work)
  Caller->>Caller: write trace config + run row with profile and remap
```

Contract shapes (additive only; both `vendor/shared` copies):
- Settings: `work_owners: string[]` (default `[]`); `work_models: { review: string; cheap: string }` (defaults above).
- Connection test provider: add value `github_work` (stored as secret `GITHUB_TOKEN_WORK`).
- Trace `config`: add optional `profile: 'work' | 'personal'`, `remapped_from: { provider: string; model: string } | null`.
- Run summary row: add nullable `profile: 'work' | 'personal' | null`, `remapped_from_provider: string | null`, `remapped_from_model: string | null`.
- Error shown to the user: `{ code: 'WORK_PROFILE_VIOLATION' | 'CONFIG', message: string, secret?: 'GITHUB_TOKEN_WORK' | 'ANTHROPIC_API_KEY' }` (names only, never values).
- Caching: GitHub clients cached per token class; all cached clients dropped when any token is saved (as today for the single token); profile is computed per operation from current settings, not cached across operations.

## Non-functional
- NF-1 Zero non-Anthropic LLM requests in a work context: verified by unit tests with mock providers that count calls per provider (expected 0 for openai/openrouter) across review, intent, brief, conventions, eval run and estimate.
- NF-2 Profile resolution adds <= 5 ms per operation (one settings read, no network).
- NF-3 No extra GitHub or LLM requests compared to today for the same operation (count per operation unchanged).
- NF-4 Back-compat: with `work_owners` empty, the existing server and client unit and integration suites pass unchanged (0 test edits needed for behaviour; only additive tests).
- NF-5 Secrets: 0 occurrences of token/key values in logs, traces, run rows and API responses (test with a known fake token value searched in captured output).
- NF-6 a11y: the "Work profile" label and remap text meet WCAG 2.1 AA (text contrast >= 4.5:1, not colour-only, exposed as text to screen readers).
- NF-7 Settings: `work_owners` accepts up to 50 entries, each 1-39 characters (GitHub owner name limit).

## Untrusted inputs
- PR titles, bodies, diffs, file names and repo code reach the LLM, as today; this feature adds no new model input. The guard (AC-16) limits WHERE they go, not what they say; existing prompt-injection guards stay.
- `work_owners` entries are typed by the owner and only compared as strings; they are never sent to a model or used in a URL or shell command.
- Error messages show secret names and repo owner names only; GitHub/Anthropic error bodies are shown as today and must not echo tokens (AC-25).

## Open questions
None. Resolved 2026-12-19 by the owner: conventions extraction maps to the work review default (AC-14); a fork of a work repo is work for LLM routing (AC-2a, EC-2).

## Traceability
| User story | Acceptance criteria |
|---|---|
| US-1 | AC-1, AC-2, AC-2a, AC-3 |
| US-2 | AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-25 |
| US-3 | AC-2a, AC-12, AC-13, AC-14, AC-16, AC-19, AC-20, AC-21, AC-26 |
| US-4 | AC-13, AC-14, AC-15 |
| US-5 | AC-19, AC-22, AC-23, AC-24 |
| US-6 | AC-11, AC-17, AC-25, AC-26 |
| US-7 | AC-4, AC-18 |

| Goal | Acceptance criteria |
|---|---|
| G1 | AC-5..AC-11 |
| G2 | AC-12..AC-15, AC-19..AC-21 |
| G3 | AC-16, AC-17, AC-20, AC-26 |
| G4 | AC-22..AC-24 |
| G5 | AC-4, AC-18, AC-23 |

## Verification hints
- AC-1, AC-15: `GET/PUT /settings` round-trip; Settings page shows the fields.
- AC-2, AC-26: unit test of the owner match (mixed case, whitespace, blank entries).
- AC-3, EC-6: change `work_owners`, start a new run without restart, check its trace profile.
- AC-4, AC-18, NF-4: run the existing suites with empty `work_owners`; mock providers see the same provider/model as before.
- AC-5..AC-9, AC-11: unit tests with a mock secrets store holding two fake tokens; assert which token each owner's client and clone/fetch receive; missing work token -> error naming `GITHUB_TOKEN_WORK`.
- AC-10: Settings UI test - second field, Test connection sends `github_work`, no value rendered.
- AC-12..AC-14, AC-21, NF-1: service tests with mock `anthropic`/`openai`/`openrouter` providers and call counters.
- AC-16: unit test - force a non-Anthropic resolution in a work context (including embeddings) -> violation error, 0 calls on the mock.
- AC-17: mock secrets without `ANTHROPIC_API_KEY` -> config error naming it; 0 OpenRouter calls.
- AC-19, EC-10: eval run and estimate tests with one case whose `source.repo` is `SkillsTown/x`.
- AC-20: CI export service test for a work repo -> refused; mock GitHub sees no write calls.
- AC-22..AC-24: `GET /runs/:id/trace` and the PR runs list show `profile` and remap; client test renders the label from messages.
- AC-25, NF-5: capture logs/trace/response for a failing and a passing run with a fake token string; assert it is absent.
- Live check: one review on a real `SkillsTown` PR with an OpenRouter agent -> trace shows `anthropic / claude-sonnet-5-5`, profile `work`, remapped from the OpenRouter model; OpenRouter dashboard shows no new request.
