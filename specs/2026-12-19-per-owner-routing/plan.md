# Per-owner routing (work profile) - Implementation Plan
Spec: specs/2026-12-19-per-owner-routing/spec.md (status approved, commit a30730b)
Branch: feat/per-owner-routing

## Execution mode
Recommended: **multi-agent** (`/run-plan multi`). 17 tasks, up to 5 run at the same time, each small
enough for one Sonnet implementer. The DAG also works **single-agent**: run the tasks in the order of
*Parallel groups*, left to right.

## Recommendations (advice only, not new requirements)
- **Keep the method names `container.llm()` / `container.github()` / `container.githubActions()` and add
  a context argument.** About 15 unit tests stub the container as `{ llm: async () => mock, github:
  async () => gh } as unknown as Container` (e.g. `server/test/intent-service.test.ts:48`,
  `server/test/run-executor-skills.test.ts:57`, `server/test/eval-run-service.test.ts:161`). Those stubs
  ignore extra arguments, so they keep working without edits (NF-4).
- **The container decides the effective provider and model, not the service.** `container.llm(configured,
  ctx)` resolves the route, runs the guard, and in a work context returns an Anthropic provider wrapped
  so that every request uses the effective model. Services read the route back with `routeOf(provider)`
  (or `routeOfError(err)` on failure) only to write traces and run rows. A service cannot pick the
  provider itself, so the guard cannot be skipped (AC-16). Stubbed providers have no route, so they mean
  "personal, as configured" (AC-18, AC-23).
- **Make the context arguments optional first, required last (T13).** That keeps every group green
  while call sites are migrated. In T13 the TypeScript compiler then proves that every LLM and GitHub
  call site passes a repo context (EC-14). A static test makes sure the two explicit "no repo data"
  escapes are only used where they belong.
- **Store fork state as an enum, not only a nullable parent.** `fork_check = pending | not_fork | fork |
  failed` tells "not a fork" apart from "not checked yet". AC-2a's fail-safe rule applies to `pending`
  and `failed`.
- After deploy, click "Poll" once on each repo (or open its PR list). That fills `fork_check`, so
  personal repos stop being treated as work by the fail-safe rule (see Risks R1).

## Overview
Add a work profile: a repo whose owner (or fork parent) is listed in the `work_owners` setting is a work
repo. For work repos the studio uses the `GITHUB_TOKEN_WORK` secret for the GitHub API and git, and sends
every LLM call only to Anthropic, remapping other providers to two configurable Claude defaults.
Everything is resolved at two choke points in `server/src/platform/container.ts`: GitHub/git token by
owner, and LLM provider by route with a hard guard. Runs, traces, brief meta and eval configs record the
effective provider/model, the profile and the remap. The UI shows a "Work profile" label.

## Requirements (copied from the spec by id)
- AC-1 The studio shall store a non-secret workspace setting `work_owners` (list of GitHub owner names, default empty) that the owner can read and edit in Settings. (US-1)
- AC-2 The studio shall classify a repo as work when its owner matches any `work_owners` entry ignoring case and surrounding whitespace (`skillstown`, `SkillsTown`, ` SKILLSTOWN ` all match `SkillsTown`), and as personal otherwise. (US-1)
- AC-2a When a repo is a GitHub fork whose parent owner matches `work_owners`, the studio shall treat it as work for LLM routing (AC-12..AC-16) while its GitHub token is still chosen by its own owner (AC-5); the parent owner is read from GitHub when the repo is imported or synced. If the fork parent cannot be determined, the studio shall treat the repo as work for LLM routing (fail safe) and show why. (owner decision 2026-12-19) (US-1, US-3)
- AC-3 When `work_owners` is saved, the studio shall apply the new classification to the next GitHub call, clone/fetch and LLM resolution without a server restart. (US-1)
- AC-4 While `work_owners` is empty, the studio shall use the same token (`GITHUB_TOKEN`) and the same provider/model resolution as before this feature for every repo, and shall ignore any stored work token and work model defaults. (US-7)
- AC-5 The studio shall keep the secret `GITHUB_TOKEN` as the token for personal repos (and for all repos while AC-4 holds), and shall add a second secret `GITHUB_TOKEN_WORK` used only for work repos. (US-2)
- AC-6 When the studio makes a GitHub API call for a repo (sync, poll, PR detail, files, comments, intent/brief context, CI export, CI ingest, actions), it shall authenticate with the token chosen by that repo's owner per AC-5. (US-2)
- AC-7 When the studio clones or fetches a repo, it shall authenticate with the token chosen by that repo's owner per AC-5. (US-2)
- AC-8 When a repo is imported by URL, the studio shall choose the token by the owner in that URL before the repo exists in the DB. (US-2)
- AC-9 The studio shall keep authenticated GitHub clients separate per token, so that a client built with one token is never reused for a repo of the other class; when either token is changed in Settings, the next call shall use the new token. (US-2)
- AC-10 Settings -> API keys shall show a second GitHub token field ("GitHub token (work)") with the same save and "Test connection" behaviour as the existing field; neither field shall ever display a stored key value. (US-2)
- AC-11 If a GitHub call or clone/fetch is needed for a work repo and `GITHUB_TOKEN_WORK` is not set, then the studio shall fail that operation with a configuration error that names the missing secret `GITHUB_TOKEN_WORK` and shall not try `GITHUB_TOKEN` instead. (US-6)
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
- AC-22 When a run (review agent, intent, brief, eval execution) finishes or fails in a work context, its trace config and its run-history row shall show the effective provider and model, a profile value `work`, and, when mapping happened, the originally configured provider and model. (US-5)
- AC-23 While a run is personal, its trace and run row shall show `personal` (or no profile field on runs created before this feature) and no remap. (US-5)
- AC-24 The PR page and the run trace view shall show a visible "Work profile" label for runs with profile `work`, and the remap ("configured X -> ran Y") when present, with text from the message files and readable by screen readers. (US-5)
- AC-25 The studio shall never write either GitHub token or `ANTHROPIC_API_KEY` to logs, traces, run rows, error messages or API responses; error messages name the secret, not its value. (US-2, US-6)
- AC-26 The work-profile guard (AC-16), the owner match (AC-2, AC-2a), the token choice (AC-5, AC-11) and the model mapping (AC-12..AC-14) shall each be covered by unit tests that run without real keys or network. (US-3, US-6)

## Affected modules & contracts
**Shared contracts (BOTH copies, identical; `server/test/vendor-shared-sync.test.ts`)**
- NEW `contracts/work-profile.ts`: `WorkProfile = 'work'|'personal'`; `WorkOwners` (preprocess: trim,
  drop blanks; then array of 1-39 chars, max 50, NF-7); `WorkModels {review, cheap}`;
  `WORK_MODEL_DEFAULTS = {review:'claude-sonnet-5-5', cheap:'claude-haiku-5-5'}`;
  `RemappedFrom {provider, model}`; `WorkProfileErrorCode = 'WORK_PROFILE_VIOLATION'|'CONFIG'`;
  `WorkProfileErrorDetails {secret?: 'GITHUB_TOKEN_WORK'|'ANTHROPIC_API_KEY'}`; `ForkCheck` enum.
- `contracts/platform.ts` (additive): `SettingsKnown.work_owners` (default `[]`),
  `SettingsKnown.work_models` (default `WORK_MODEL_DEFAULTS`); `ConnTestProvider` + `'github_work'`;
  `SecretsStatus.github_work` (`z.boolean().optional()`).
- `contracts/trace.ts` (additive): `RunTrace.config.profile?`, `RunTrace.config.remapped_from?` (nullable);
  `RunSummary.profile`, `remapped_from_provider`, `remapped_from_model` (`.nullish()`).
- `contracts/eval-pipeline.ts` (additive): `EvalFrozenConfig.profile?`, `remapped_from?`, `source_repos?`.
- `contracts/brief-api.ts` (additive): `BriefMeta.profile?`, `BriefMeta.remapped_from?`.
- `index.ts`: `export * from './contracts/work-profile.js'`.
- Server-only (allowed drift, `server/test/vendor-shared-sync.test.ts:18`): `server/src/vendor/shared/adapters.ts`
  `GitHubClient.getRepoFork(repo)`; `SecretKey` + `'GITHUB_TOKEN_WORK'`.

**server**
- NEW `src/modules/work-profile/` (domain + repository + service, no routes): `constants.ts`, `helpers.ts`,
  `repository.ts`, `service.ts`.
- `src/platform/container.ts` (choke point), NEW `src/platform/llm-routing.ts`, `src/platform/errors.ts`.
- Adapters: `src/adapters/git/simple-git.ts`, `src/adapters/github/octokit.ts`, `src/adapters/mocks.ts`.
- DB: `src/db/schema/repos.ts` (`fork_parent_owner`, `fork_check`), `src/db/schema/runs.ts`
  (`profile`, `remapped_from_provider`, `remapped_from_model` on `agent_runs`); new migration via
  `pnpm db:generate` (next is `0019_*`, last is `src/db/migrations/0018_bored_pride.sql`).
- Call sites: `modules/reviews/*`, `intent`, `brief`, `conventions`, `eval`, `ci`, `repos`, `pulls`,
  `polling`, `settings`, `agents`.

**client**
- `src/vendor/ui/nav.ts` (`SETTINGS_SECTIONS` + work-profile), settings view + 2 panels, NEW shared
  `src/components/work-profile-badge/`, `RunHistory`, `TraceBody`, `messages/en/{settings,runs}.json`.

**Not touched:** reviewer-core, agent-runner, mcp-server, e2e (no flows change; `cd e2e && npm run typecheck`
not needed).

### Call-site inventory (EC-14: every LLM and GitHub call gets a repo context)
| Call site (read) | Today | After | Task |
|---|---|---|---|
| `platform/container.ts:103` git `getToken` | `GITHUB_TOKEN` | token by `repo.owner` (throws for work without `GITHUB_TOKEN_WORK`) | T4a |
| `modules/repos/service.ts:56` clone job | git clone | + fork check `github(owner).getRepoFork` after clone | T5 |
| `modules/polling/routes.ts:28` | `github()` | `github(repo.owner)` + fork check if pending/failed | T5 |
| `modules/pulls/routes.ts:37,204,302,325` | `github()` | `github(repo.owner)`; list route (37) + fork check if pending/failed | T5 |
| `modules/intent/service.ts:92` refs | `github()` | `github(repoRow.owner)` | T7 |
| `modules/intent/service.ts:103` | `llm(choice.provider)` | `llm(choice.provider, {repos:[repo], model, tier:'cheap'})` | T7 |
| `modules/conventions/service.ts:103` | `llm(choice.provider)` | tier `'review'` (AC-14) | T7 |
| `modules/brief/service.ts:152` | `llm(choice.provider)` | tier `'cheap'`; load repo before LLM | T8 |
| `modules/brief/service.ts:340` linked issue | `github()` | `github(ref.owner)` | T8 |
| `modules/reviews/run-executor.ts:205` | `llm(agent.provider)` | tier `'review'`, per agent (AC-21) | T6 |
| `modules/eval/run-service.ts:169,228,403` | `llm(p)` | ctx from case `source.repo` | T9 |
| `modules/eval/batch-service.ts:151` key check | `llm(provider)` | ctx from case `source.repo` | T9 |
| `modules/eval/estimate-service.ts:70,216` | `llm(p)` | ctx; price effective model | T10 |
| `modules/ci/export-service.ts:79-80` | `github()`, `githubActions()` | refuse work repo first; then `(owner)` | T11 |
| `modules/ci/ingest-service.ts:43` | `githubActions()` once | `githubActions(owner)` per installation | T11 |
| `modules/settings/routes.ts:85,89` test-connection | `github()` / `llm()` | `githubForClass('personal'|'work')`, `llm(p, NO_REPO_DATA)` | T12 |
| `modules/agents/service.ts:228` listModels | `llm(provider)` | `llm(provider, NO_REPO_DATA)` (no repo data sent) | T13 |
| `platform/container.ts:247` `embedder()` (no callers today, EC-13) | OpenAI | `embedder(ctx)`; work -> violation | T4b |
| `platform/container.ts:163` price book | OpenRouter `/models` | unchanged (EC-20, no repo data) | - |

## Architecture
Onion placement: pure rules in `modules/work-profile/helpers.ts` (domain); settings/repo reads in its
`repository.ts`; `WorkProfileService` (application) is built by the container like `RepoIntelService`
(`platform/container.ts:137`); the guard and token choice live in the container (infrastructure /
composition root). Modules never import adapters; they only call `container.llm/github/githubActions`.

```mermaid
flowchart LR
  subgraph Modules
    RX[reviews run-executor] & IN[intent] & BR[brief] & CO[conventions] & EV[eval run/batch/estimate]
    PU[pulls / polling / repos] & CI[ci export / ingest]
  end
  subgraph Container[platform/container.ts - choke points]
    LLM["llm(configured, ctx)"] --> RT[WorkProfileService.resolveRoute]
    RT --> G{work and provider != anthropic?}
    G -- yes --> V[throw WorkProfileViolationError]
    G -- no --> K{key present?}
    K -- no, work --> WC[WorkConfigError names ANTHROPIC_API_KEY]
    K -- yes --> P[provider; remap -> RoutedLlmProvider]
    GH["github(owner) / githubActions(owner) / git getToken(repo)"] --> TC[token class by owner]
    TC --> C1[(client cache: work)] & C2[(client cache: personal)]
  end
  RX & IN & BR & CO & EV --> LLM
  PU & CI & IN & BR --> GH
  RT --> S[(settings: work_owners, work_models)]
  RT --> R[(repos: fork_parent_owner, fork_check)]
```

Key types (new `server/src/platform/llm-routing.ts`):
```ts
type RepoSubject = { owner: string; fullName: string; forkParentOwner?: string | null; forkCheck?: ForkCheck };
type LlmContext = { workspaceId: string; repos: RepoSubject[]; model: string; tier: 'review' | 'cheap' };
const NO_REPO_DATA: unique symbol;  // list models / test connection / price book only
type LlmRoute = { profile: WorkProfile; provider: Provider; model: string;
                  remappedFrom: { provider: string; model: string } | null; reason: string | null };
routeOf(p: LLMProvider): LlmRoute | undefined;     routeOfError(e: unknown): LlmRoute | undefined;
```
Rules: `repos: []` = personal (manual eval cases, AC-19). Any repo work = whole context work. If
`forkCheck` is missing on a subject, the service reads it from `repos` by `(workspaceId, fullName)`;
not found / `pending` / `failed` + non-empty `work_owners` = work with a `reason` (AC-2a fail safe).
`work_owners` for the token choice is the union over workspaces (the git adapter has no workspace id;
the app is single-workspace, `adapters/auth/local.ts:9`). Profile is computed per call, never cached
across operations (AC-3); a run resolves its LLM once, so it keeps its profile (EC-6).

## Tasks

### T1 Shared contracts + settings provider map
- Action: Create `contracts/work-profile.ts` in both copies and the additive edits listed in *Affected
  modules & contracts* (platform, trace, eval-pipeline, brief-api, index.ts), identical in both copies.
  Add `github_work: 'GITHUB_TOKEN_WORK'` to `SECRET_KEY_BY_PROVIDER`, and narrow the test-connection branch
  in `settings/routes.ts` to `provider === 'github' || provider === 'github_work'` (keep today's
  `githubWithToken` / `github()` calls; T12 makes it class-aware) so the server typechecks. Add a contract
  test: defaults, `WorkOwners` trims and drops blanks, rejects 51 entries and a 40-char owner, accepts
  old `RunTrace`/`RunSummary` payloads without the new fields.
- Package / Type: server + client / backend (contracts)
- Skills: zod, typescript-expert
- Owned paths: `server/src/vendor/shared/contracts/work-profile.ts` (new), `client/src/vendor/shared/contracts/work-profile.ts` (new), `server/src/vendor/shared/contracts/platform.ts`, `client/src/vendor/shared/contracts/platform.ts`, `server/src/vendor/shared/contracts/trace.ts`, `client/src/vendor/shared/contracts/trace.ts`, `server/src/vendor/shared/contracts/eval-pipeline.ts`, `client/src/vendor/shared/contracts/eval-pipeline.ts`, `server/src/vendor/shared/contracts/brief-api.ts`, `client/src/vendor/shared/contracts/brief-api.ts`, `server/src/vendor/shared/index.ts`, `client/src/vendor/shared/index.ts`, `server/src/modules/settings/constants.ts`, `server/src/modules/settings/routes.ts`, `server/test/work-profile-contract.test.ts` (new)
- Covers: AC-1, AC-5, AC-10, AC-15, AC-22, AC-23
- Depends-on: -
- Acceptance: test `work-profile-contract.test.ts` passes; sync test passes; both packages typecheck -
  verify with `cd server && pnpm typecheck && pnpm exec vitest run test/work-profile-contract.test.ts test/vendor-shared-sync.test.ts` and `cd client && pnpm typecheck`
- Gotchas: the implementer guard blocks Bash commands that mention the vendor/shared path, use Write/Edit
  (`server/INSIGHTS.md:37`). Additive only; never change the meaning of an existing field (root `AGENTS.md`).
  The comment in `server/src/modules/settings/feature-models.ts:26` ("existing vendor/shared files must not
  be edited") is outdated; additive edits in both copies are allowed now.

### T2 DB columns + generated migration
- Action: `repos`: add `forkParentOwner: text('fork_parent_owner')` (nullable) and
  `forkCheck: text('fork_check', { enum: ['pending','not_fork','fork','failed'] }).notNull().default('pending')`.
  `agent_runs`: add nullable `profile: text('profile', { enum: ['work','personal'] })`,
  `remappedFromProvider: text('remapped_from_provider')`, `remappedFromModel: text('remapped_from_model')`.
  Then run `pnpm db:generate` (creates `0019_*.sql` + meta). Do NOT run `pnpm db:migrate` on the shared DB.
- Package / Type: server / backend
- Skills: drizzle-orm-patterns
- Owned paths: `server/src/db/schema/repos.ts`, `server/src/db/schema/runs.ts`, `server/src/db/migrations/0019_*.sql` (new, generated only), `server/src/db/migrations/meta/_journal.json` + `meta/0019_snapshot.json` (generated only)
- Covers: AC-2a, AC-22, AC-23
- Depends-on: -
- Acceptance: one new migration with only `ALTER TABLE ... ADD COLUMN` for the 5 columns (no DROP);
  typecheck green - verify with `cd server && pnpm db:generate && pnpm typecheck` and
  `git -C /Users/voievodskyi/course/dev-digest diff --stat -- server/src/db/migrations` (only new files)
- Gotchas: never hand-edit existing migrations (root `AGENTS.md`). All worktrees share one Postgres; do
  not migrate it (`server/INSIGHTS.md:28`). Old rows get `fork_check='pending'` (see Risks R1). If the
  guard blocks `pnpm db:generate`, stop and report; the main session runs it (`server/INSIGHTS.md:35`).

### T3 Work-profile domain, repository and service
- Action: New module `server/src/modules/work-profile/`.
  `helpers.ts` (pure): `normalizeOwners(list)` (trim, lowercase, drop blanks, dedupe), `isWorkOwner(owner, owners)`,
  `classifyRepo(subject, owners)` -> `{profile, reason}` (owner match; fork parent match; `pending`/`failed`/unknown
  -> work with reason when owners non-empty; empty owners -> personal always, AC-4),
  `combineProfiles(results)`, `tokenClassFor(owner, owners)` -> `'work'|'personal'`,
  `mapRoute({profile, configured, tier, workModels})` -> `LlmRoute` (AC-12/13/14/18).
  `repository.ts`: `workOwnersAllWorkspaces()`, `workSettings(workspaceId)` (owners + models with
  `WORK_MODEL_DEFAULTS` fallback), `forkInfo(workspaceId, fullNames[])` (one query).
  `service.ts`: `WorkProfileService(db)` with `tokenClassFor(owner)`, `classify(workspaceId, subjects)`,
  `resolveRoute(configured: {provider, model}, ctx: LlmContext)`. Types `RepoSubject`, `LlmContext`, `LlmRoute`
  may live in `helpers.ts` (re-exported by T4b's `llm-routing.ts`). No container import.
- Package / Type: server / backend
- Skills: onion-architecture, drizzle-orm-patterns, typescript-expert
- Owned paths: `server/src/modules/work-profile/constants.ts` (new), `server/src/modules/work-profile/helpers.ts` (new), `server/src/modules/work-profile/repository.ts` (new), `server/src/modules/work-profile/service.ts` (new), `server/test/work-profile-helpers.test.ts` (new), `server/test/work-profile-service.test.ts` (new)
- Covers: AC-2, AC-2a, AC-3, AC-4, AC-12, AC-13, AC-14, AC-15, AC-18, AC-26
- Depends-on: T1, T2
- Acceptance: tests cover `skillstown`/`SkillsTown`/` SKILLSTOWN ` match (EC-1), blanks/duplicates (EC-16),
  fork parent match (EC-2), pending/failed fail-safe with reason, empty list -> personal + configured model
  unchanged, anthropic agent keeps its model, openrouter agent -> `claude-sonnet-5-5`, intent default
  (openrouter deepseek) -> `claude-haiku-5-5` (EC-7), conventions tier review, custom `work_models` used,
  service reads settings again on the next call (AC-3) - verify with
  `cd server && pnpm typecheck && pnpm exec vitest run test/work-profile-helpers.test.ts test/work-profile-service.test.ts`
- Gotchas: repository queries are scoped by `workspaceId` except the explicit union read for tokens
  (document why in a comment). Service tests use a fake repository object, no DB (`*.it.test.ts` only for DB).

### T4a Container: GitHub and git token by owner
- Action: In `container.ts`: add `workProfile` getter (+ `ContainerOverrides.workProfile`,
  `githubFactory?: (token) => GitHubClient`, `githubActionsFactory?`); `githubTokenFor(owner)`
  (empty owners -> `GITHUB_TOKEN`, AC-4; work -> `GITHUB_TOKEN_WORK` or `WorkConfigError` naming it, never
  falling back, AC-11; personal -> `GITHUB_TOKEN`, message unchanged "GITHUB_TOKEN is not configured", EC-5);
  `github(owner?: string)` / `githubActions(owner?: string)` (owner optional until T13; no owner = today);
  `githubForClass('personal'|'work')` for Settings test only; clients cached in a `Map` per token class
  (AC-9), cleared by `invalidateSecretCaches()`. Git: `getToken: (repo) => this.gitTokenFor(repo.owner)`.
  `simple-git.ts`: `getToken?: (repo: RepoRef) => Promise<string | undefined>`, `netGit(baseDir, repo)` at
  the 4 call sites (`simple-git.ts:187,202,210,222`). `errors.ts`: `WorkConfigError extends ConfigError`
  (code `'CONFIG'`, `details.secret`), `WorkProfileViolationError extends AppError` (code
  `'WORK_PROFILE_VIOLATION'`, 422). Server `adapters.ts`: `GitHubClient.getRepoFork(repo): Promise<{ fork:
  boolean; parentOwner: string | null }>`, `SecretKey | 'GITHUB_TOKEN_WORK'`; implement in `octokit.ts`
  (`rest.repos.get` -> `data.fork`, `data.parent?.owner.login`) and `MockGitHubClient` (configurable).
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert, security
- Owned paths: `server/src/platform/container.ts`, `server/src/platform/errors.ts`, `server/src/vendor/shared/adapters.ts`, `server/src/adapters/github/octokit.ts`, `server/src/adapters/git/simple-git.ts`, `server/src/adapters/mocks.ts`, `server/test/work-profile-github-routing.test.ts` (new)
- Covers: AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-11, AC-25, AC-26
- Depends-on: T3
- Acceptance: tests with `MockSecretsProvider({GITHUB_TOKEN:'tok-personal-FAKE', GITHUB_TOKEN_WORK:'tok-work-FAKE'})`,
  a fake `workProfile` and a recording `githubFactory`: work owner -> work token, personal -> personal token,
  empty owners -> personal token for `SkillsTown` (AC-4), two classes -> two client instances (AC-9), after
  `invalidateSecretCaches()` + new secret -> new token, missing work token -> error message contains
  `GITHUB_TOKEN_WORK` and not any token value, factory never called with the personal token (AC-11); git
  `getToken({owner:'SkillsTown',...})` returns the work token (AC-7/8); a fork owned by a personal account
  gets the personal token (AC-2a token rule); the existing git adapter tests still pass - verify with
  `cd server && pnpm typecheck && pnpm exec vitest run test/work-profile-github-routing.test.ts test/git-adapter-safety.test.ts test/adapters.test.ts`
- Gotchas: the token goes in a `GIT_CONFIG_*` header, never the URL (`simple-git.ts:103`); keep that.
  `secrets.json` is cached in `LocalSecretsProvider` (`server/INSIGHTS.md:14`); env fallback already covers
  `GITHUB_TOKEN_WORK` (`adapters/secrets/local.ts:41`). `adapters.ts` may drift from the client copy
  (`server/test/vendor-shared-sync.test.ts:18`), so edit only the server copy. 8 git tests fail on Windows on
  main too (`server/INSIGHTS.md:55`), not relevant on macOS.

### T4b Container: LLM route, guard and routed provider
- Action: New `server/src/platform/llm-routing.ts`: `LlmContext`, `NO_REPO_DATA`, `RoutedLlmProvider`
  (wraps the Anthropic provider; replaces `model` in `complete`/`completeStructured` with the route model;
  `id = 'anthropic'`), `routeOf()`, `routeOfError()`. In `container.ts`: `llm(configured, ctx?: LlmContext |
  typeof NO_REPO_DATA)` (ctx optional until T13; none = today). With ctx: `workProfile.resolveRoute` -> guard
  (`profile==='work' && route.provider!=='anthropic'` -> `WorkProfileViolationError`, before any adapter is
  built, AC-16) -> missing `ANTHROPIC_API_KEY` in work -> `WorkConfigError` "ANTHROPIC_API_KEY is not configured;
  <owner/name> is a work repo" (AC-17, no fallback) -> provider; attach the route (also on personal routes).
  Errors carry the route for `routeOfError`. `embedder(ctx?)`: work ctx -> `WorkProfileViolationError` (AC-16,
  EC-13). `llmWithKey` unchanged (candidate key test, no repo data).
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert, security
- Owned paths: `server/src/platform/container.ts`, `server/src/platform/llm-routing.ts` (new), `server/test/work-profile-llm-guard.test.ts` (new)
- Covers: AC-3, AC-4, AC-12, AC-13, AC-14, AC-16, AC-17, AC-18, AC-26
- Depends-on: T4a
- Acceptance: tests with `ContainerOverrides.llm` = counting `MockLLMProvider`s for openai/anthropic/openrouter
  and a fake `workProfile`: work + openrouter agent -> anthropic mock called with `claude-sonnet-5-5`, 0 calls on
  openrouter/openai (NF-1); work + anthropic -> own model; personal -> same provider/model as configured; a
  forced non-anthropic work route (stub `resolveRoute`) -> `WorkProfileViolationError`, 0 calls on all mocks;
  `embedder(workCtx)` -> violation; no anthropic key in work -> message names `ANTHROPIC_API_KEY` and "work
  repo", 0 OpenRouter calls; changing fake `work_owners` between two calls changes the route (AC-3) - verify with
  `cd server && pnpm typecheck && pnpm exec vitest run test/work-profile-llm-guard.test.ts`
- Gotchas: `overrides.llm` must still be routed (guard runs before the override lookup), else tests can
  bypass the guard. Do not change the Anthropic adapter (`server/INSIGHTS.md:61`).

### T5 Repos, pulls and polling: token by owner + fork parent sync
- Action: `repos/repository.ts`: `updateForkInfo(repoId, {forkParentOwner, forkCheck})`. `repos/service.ts`:
  `syncForkInfo(repo)` = `container.github(owner).getRepoFork(...)` -> `fork`/`not_fork`; any error ->
  `failed` (never throws); call it at the end of `runCloneJob` (import and refresh, AC-2a/AC-8). `polling/routes.ts`
  and `pulls/routes.ts`: pass `repo.owner` to every `container.github(...)` (`pulls/routes.ts:37,204,302,325`,
  `polling/routes.ts:28`); in the poll route and the PR list route call `RepoService.syncForkInfo` only when
  `forkCheck` is `pending` or `failed` (one extra GitHub call per repo, once; NF-3).
- Package / Type: server / backend
- Skills: fastify-best-practices, drizzle-orm-patterns, onion-architecture
- Owned paths: `server/src/modules/repos/repository.ts`, `server/src/modules/repos/service.ts`, `server/src/modules/polling/routes.ts`, `server/src/modules/pulls/routes.ts`, `server/test/repos-fork-sync.test.ts` (new)
- Covers: AC-2a, AC-6, AC-8, AC-11
- Depends-on: T2, T4a
- Acceptance: tests with a stub container recording `github(owner)` args: clone job for `SkillsTown/api` calls
  `github('SkillsTown')` and stores `fork_check`; fork with parent `SkillsTown` stores parent; GitHub error ->
  `failed`; already `not_fork` -> no extra call; existing suites unchanged - verify with
  `cd server && pnpm typecheck && pnpm exec vitest run test/repos-fork-sync.test.ts test/repos-url.test.ts test/pulls-status.test.ts`
- Gotchas: `pulls/routes.ts`, `polling/routes.ts` are known legacy routes with DB/adapters in the route
  (`onion-architecture` skill); do not refactor them here, only change the calls. The PR list falls back to
  persisted PRs when GitHub fails (`pulls/routes.ts:39`); a work repo without work token must still log and
  serve persisted PRs, not crash.

### T6 Review runs: route per agent, run row and trace
- Action: `run-executor.ts:205`: `container.llm(agent.provider, {workspaceId, repos:[subject(repo)], model:
  agent.model, tier:'review'})`; read `route = routeOf(llm)`; pass `route.model` to `reviewPullRequest` and to
  `insertReview.model`; Live Log line `profile: work - anthropic/<model> (configured <p>/<m>)` and the fork
  reason when present. Trace `config.provider/model` = effective, `config.profile`, `config.remapped_from`
  (success and failure paths, `traceFromBuffer` uses `routeOfError(err)` when the route is known; personal ->
  `profile: 'personal'`, `remapped_from: null`). `completeAgentRun` gets optional `provider, model, profile,
  remappedFromProvider, remappedFromModel` (facade `reviews/repository.ts:162` + `run.repo.ts:168`);
  `toRunSummary` (`reviews/helpers.ts:65`) maps the 3 new fields (null on old rows).
- Package / Type: server / backend
- Skills: onion-architecture, drizzle-orm-patterns, typescript-expert
- Owned paths: `server/src/modules/reviews/run-executor.ts`, `server/src/modules/reviews/repository.ts`, `server/src/modules/reviews/repository/run.repo.ts`, `server/src/modules/reviews/helpers.ts`, `server/test/run-executor-work-profile.test.ts` (new)
- Covers: AC-12, AC-13, AC-16, AC-17, AC-21, AC-22, AC-23
- Depends-on: T4b, T2
- Acceptance: executor tests (pattern of `server/test/run-executor-parallel.test.ts:52`) with a container whose
  `llm` returns a routed mock: 2 agents (openrouter + anthropic) on a work repo -> each row/trace has its own
  effective model, profile `work`, remap only on the openrouter one (AC-21, EC-8); violation error -> run
  `failed` with that error text and trace profile `work`; personal run -> profile `personal`, no remap; existing
  executor tests unchanged - verify with
  `cd server && pnpm typecheck && pnpm exec vitest run test/run-executor-work-profile.test.ts test/run-executor-parallel.test.ts test/run-executor-skills.test.ts test/run-executor-intent.test.ts test/run-executor-project-context.test.ts test/reviews-helpers.test.ts`
- Gotchas: any code that sets a run failed must also set `error` (`server/INSIGHTS.md:26`). Runs of one
  multi-agent start share `ran_at` (`server/INSIGHTS.md:25`). The row is created at queue time with the
  configured model (`reviews/service.ts:122`); overwrite it at completion, do not change creation.

### T7 Intent and conventions routing
- Action: `intent/service.ts`: `github(repoRow.owner)` (`:92`); `llm(choice.provider, {..., tier:'cheap'})`
  (`:103`); classify with `route.model`; log `intent: profile work - anthropic/<model> (configured ...)` (goes
  into each review run's Live Log and persisted trace log). `conventions/service.ts:103`: tier `'review'`
  (AC-14 owner decision); `modelLabel` = effective `provider/model`.
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert
- Owned paths: `server/src/modules/intent/service.ts`, `server/src/modules/conventions/service.ts`, `server/test/intent-work-profile.test.ts` (new), `server/test/conventions-work-profile.test.ts` (new)
- Covers: AC-6, AC-14, AC-16, AC-17, AC-18, AC-22
- Depends-on: T4b
- Acceptance: intent on a work PR with default intent model (openrouter deepseek) -> anthropic mock called with
  `claude-haiku-5-5`, 0 openrouter calls (EC-7), log line has `profile work` and the remap; conventions on a work
  repo -> `claude-sonnet-5-5`; personal -> configured model; existing tests unchanged - verify with
  `cd server && pnpm typecheck && pnpm exec vitest run test/intent-work-profile.test.ts test/conventions-work-profile.test.ts test/intent-service.test.ts test/conventions-service.test.ts`
- Gotchas: intent computation is shared per PR via `inFlight` (`intent/service.ts:15`); fine, one profile per PR.

### T8 Brief routing and meta
- Action: `brief/service.ts`: load `repoRow` BEFORE resolving the LLM (today it is after, `:152` vs `:161`);
  `llm(choice.provider, {..., tier:'cheap'})`; use `route.model` in `completeStructured` and in meta;
  keep a `WorkConfigError`/`WorkProfileViolationError` message as is (today any `ConfigError` is rewritten to
  "No API key for X", `:154`); `fetchLinkedIssue` -> `github(ref.owner)`. `brief/helpers.ts` `buildMeta`: add
  `profile`, `remapped_from`.
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert
- Owned paths: `server/src/modules/brief/service.ts`, `server/src/modules/brief/helpers.ts`, `server/test/brief-work-profile.test.ts` (new)
- Covers: AC-6, AC-14, AC-16, AC-17, AC-22, AC-23
- Depends-on: T4b
- Acceptance: work PR -> anthropic `claude-haiku-5-5`, meta `profile:'work'`, `remapped_from` = configured;
  missing anthropic key -> error names `ANTHROPIC_API_KEY` and "work repo"; violation -> failed with that
  message; personal -> meta `profile:'personal'`, `remapped_from:null`; existing brief tests unchanged - verify with
  `cd server && pnpm typecheck && pnpm exec vitest run test/brief-work-profile.test.ts test/brief-service.test.ts test/brief-helpers.test.ts`
- Gotchas: do not pick a reasoning model for capped structured calls (`server/INSIGHTS.md:9`); Haiku is fine.

### T9 Eval runs and batches: work context from case source repos
- Action: `eval/repository.ts`: `caseSourceRepos(ws, owner, caseIds?)` -> distinct `source.repo` (non-null)
  of the active cases. `run-service.ts`: deps `llm` type becomes `(provider, ctx?: LlmContext) => ...`;
  `requireKey` probes with ctx from `caseSourceRepos`; `prepareRun` resolves the route (probe) and freezes
  effective `provider/model` + `profile`, `remapped_from`, `source_repos` in the config and row;
  `execute` calls `llmFor(config.provider, ctx from config.source_repos ?? [])`; a `WorkConfigError` /
  violation keeps its own message (today rewritten at `:405`). `batch-service.ts:151` key check with ctx.
  `helpers.ts` `freezeConfig` accepts the new optional fields.
- Package / Type: server / backend
- Skills: onion-architecture, drizzle-orm-patterns, typescript-expert
- Owned paths: `server/src/modules/eval/repository.ts`, `server/src/modules/eval/run-service.ts`, `server/src/modules/eval/batch-service.ts`, `server/src/modules/eval/helpers.ts`, `server/test/eval-work-profile.test.ts` (new)
- Covers: AC-16, AC-17, AC-19, AC-22, AC-23
- Depends-on: T4b
- Acceptance: run with one `SkillsTown/x` case + one manual case on an openrouter agent -> whole run work, row
  `provider='anthropic'`, `model='claude-sonnet-5-5'`, config `remapped_from` = configured, 0 openrouter calls
  (EC-9); only manual cases -> personal, unchanged; missing anthropic key -> run fails with the work message;
  existing eval tests unchanged - verify with
  `cd server && pnpm typecheck && pnpm exec vitest run test/eval-work-profile.test.ts test/eval-run-service.test.ts test/eval-batch-service.test.ts test/eval-snapshot.test.ts test/eval-helpers.test.ts`
- Gotchas: eval types come from `@devdigest/shared/contracts/eval-pipeline.js`, not the barrel
  (`server/INSIGHTS.md:23`). Existing tests build `new EvalRunService({} as Container, deps)`
  (`server/test/eval-run-service.test.ts:154`): with a stubbed repo that lacks `caseSourceRepos`, use
  `this.repo.caseSourceRepos?.(...) ?? []` (personal) so they stay unchanged. Do not touch server code while a
  live eval run is in flight (`server/INSIGHTS.md:15`).

### T10 Eval estimate prices the effective model
- Action: `estimate-service.ts`: `hasKey(provider)` becomes `probe(provider, ctx)` -> `{hasKey, route}`
  (route from `routeOf` or `routeOfError`); `estimate` and `planRunAll` pass the effective provider/model to
  `buildEstimate` and `loadHistory` when the owner's cases include a work source repo (AC-19, EC-10);
  key cache keyed by provider + profile.
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert
- Owned paths: `server/src/modules/eval/estimate-service.ts`, `server/test/eval-estimate-work-profile.test.ts` (new)
- Covers: AC-19
- Depends-on: T9
- Acceptance: openrouter agent with a `SkillsTown/x` case -> estimate `provider:'anthropic'`,
  `model:'claude-sonnet-5-5'` and its price; no anthropic key -> `missingApiKey: true` (not the OpenRouter key);
  manual-only -> unchanged; existing estimate tests unchanged - verify with
  `cd server && pnpm typecheck && pnpm exec vitest run test/eval-estimate-work-profile.test.ts test/eval-estimate-service.test.ts test/eval-estimate.test.ts`
- Gotchas: `EstimateRepo` is a `Pick<>` (`estimate-service.ts:19`); add `caseSourceRepos` as optional in the
  stub type or call it with `?.` so `server/test/eval-estimate-service.test.ts:79` keeps compiling.

### T11 CI export refusal and CI token by owner
- Action: `export-service.ts` `prepare()`: classify the repo (`container.workProfile.classify`) BEFORE any
  other check that could write; work -> `ValidationError` "CI runs use OpenRouter and are not allowed for work
  repos (<owner/name>)" with `{ code: 'work_repo' }` (preview = wizard opened, export = submitted). Then
  `github(owner)` / `githubActions(owner)`. `ingest-service.ts`: `githubActions(owner)` per installation
  (move it into the loop; a `ConfigError` still surfaces, `:50`). Add `workProfile` (personal stub) to the
  container stub in the existing test.
- Package / Type: server / backend
- Skills: onion-architecture, security
- Owned paths: `server/src/modules/ci/export-service.ts`, `server/src/modules/ci/ingest-service.ts`, `server/test/ci-work-profile.test.ts` (new), `server/test/ci-export-service.test.ts` (1-line stub addition only)
- Covers: AC-6, AC-11, AC-20
- Depends-on: T3, T4a
- Acceptance: work repo -> preview and export (`files` and `pr`) throw 422, `MockGitHubClient.committed` empty,
  `MockGitHubActionsClient.calls` empty, no `upsertInstallation` (AC-20, EC-11); ingest of a `SkillsTown` installation
  asks `githubActions('SkillsTown')` (EC-12); existing CI tests green - verify with
  `cd server && pnpm typecheck && pnpm exec vitest run test/ci-work-profile.test.ts test/ci-export-service.test.ts test/ci-ingest-service.test.ts test/ci-routes.test.ts`
- Gotchas: `ValidationError` is always 422 (`server/INSIGHTS.md:31`). The client wizard already shows the
  preview error text (`client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/_components/ExportWizard/useExportWizard.ts:58`), so no client change is needed. The runner ignores the provider (`server/INSIGHTS.md:27`), which is why the refusal is needed.

### T12 Settings server: work token test, settings round trip
- Action: `settings/routes.ts` test-connection: `github` -> `githubWithToken(key)` or `githubForClass('personal')`;
  `github_work` -> `githubWithToken(key)` or `githubForClass('work')`; save `github_work` to `GITHUB_TOKEN_WORK`
  (map from T1) and `invalidateSecretCaches()` (AC-9); LLM branch -> `llm(provider, NO_REPO_DATA)`. Redaction of
  the key in messages stays (`:96`). `GET /settings/secrets-status` returns `github_work` (map-driven, `:42`).
  `PUT /settings` validates `work_owners`/`work_models` through `SettingsUpdate` (from T1).
- Package / Type: server / backend
- Skills: fastify-best-practices, zod, security
- Owned paths: `server/src/modules/settings/routes.ts`, `server/test/settings-work-profile.test.ts` (new), `server/test/settings-work-profile.it.test.ts` (new)
- Covers: AC-1, AC-3, AC-10, AC-15, AC-25
- Depends-on: T1, T4b
- Acceptance: unit (route via `buildApp` with overrides, pattern `server/test/blast-routes.test.ts:10`):
  `github_work` with a candidate key saves to `GITHUB_TOKEN_WORK`, failure message never contains the key;
  secrets-status has `github_work` and no values. IT: `PUT /settings {work_owners:[' SkillsTown ',''], work_models}`
  then `GET` returns them; 51 owners -> 422 - verify with
  `cd server && pnpm typecheck && pnpm exec vitest run test/settings-work-profile.test.ts` and
  `cd server && DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run test/settings-work-profile.it.test.ts`
- Gotchas: Colima env for IT (`server/INSIGHTS.md:56`); always inject `secrets: new MockSecretsProvider()` in
  `buildApp` or the real key store is read (`server/INSIGHTS.md:58`).

### T13 Lock the choke points + bypass and secrets tests
- Action: make `ctx` required in `container.llm(configured, ctx)` and `embedder(ctx)`, and `owner` required
  in `github(owner)` / `githubActions(owner)`; fix the last caller `agents/service.ts:228` (`NO_REPO_DATA`,
  model listing sends no repo data). Add a static test that scans `server/src/modules/**/*.ts`: `NO_REPO_DATA`
  only in `settings/routes.ts` and `agents/service.ts`; `githubForClass` only in `settings/routes.ts`; no
  module imports `adapters/llm/*`, `adapters/github/*` or `OpenRouterProvider` (all providers come from the
  container). Add an NF-5 test: one passing and one failing work run (executor + brief) with fake values
  `tok-work-FAKE-123`, `tok-personal-FAKE-456`, `sk-ant-FAKE-789`; capture logger output, trace JSON, run row and
  error message; assert none contains any fake value.
- Package / Type: server / backend + test
- Skills: typescript-expert, security
- Owned paths: `server/src/platform/container.ts`, `server/src/modules/agents/service.ts`, `server/test/work-profile-choke-point.test.ts` (new), `server/test/work-profile-secrets.test.ts` (new)
- Covers: AC-6, AC-16, AC-25, AC-26
- Depends-on: T4b, T5, T6, T7, T8, T9, T10, T11, T12
- Acceptance: typecheck proves every call site passes a context; static test and secrets test pass; FULL unit
  suite green with no edits to existing tests other than T11's stub line (NF-4) - verify with
  `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`
- Gotchas: if typecheck fails in a module owned by another task, report it (do not edit outside Owned paths).

### C1 Client: "GitHub token (work)" key row
- Action: add `{ provider: "github_work", labelKey: "apiKeys.githubWorkLabel", hintKey: "apiKeys.githubWorkHint" }`
  to `KEY_ROWS`; messages "GitHub token (work)" + hint ("Fine-grained token for repos of your work owners").
  The row reuses `KeyRow` (password input, value cleared after save, never prefilled).
- Package / Type: client / ui
- Skills: react-testing-library, frontend-architecture
- Owned paths: `client/src/app/settings/[section]/_components/SettingsView/_components/SettingsApiKeys/constants.ts`, `client/src/app/settings/[section]/_components/SettingsView/_components/SettingsApiKeys/SettingsApiKeys.test.tsx` (additive cases), `client/messages/en/settings.json`
- Covers: AC-10, AC-25
- Depends-on: T1
- Acceptance: test renders 5 rows incl. "GitHub token (work)"; Test connection posts `{provider:"github_work", key}`;
  with `secrets-status.github_work=true` no key value is in the DOM - verify with
  `cd client && pnpm typecheck && pnpm exec vitest run "src/app/settings/[section]/_components/SettingsView/_components/SettingsApiKeys/SettingsApiKeys.test.tsx"`
- Gotchas: `pnpm test -- <path>` does not filter (`client/INSIGHTS.md:24`); `fireEvent` only (`client/INSIGHTS.md:28`).

### C2 Client: Settings -> Work Profile section
- Action: add `{ key: "work-profile", label: "Work Profile" }` to `SETTINGS_SECTIONS`; `SECTION_WORK_PROFILE`
  + branch in `SettingsView`; new `SettingsWorkProfile` panel: textarea/list of work owners (one per line),
  Save via `useUpdateSettings({ work_owners })`; two `SearchableSelect`s for `work_models.review/cheap` fed by
  `useProviderModels("anthropic")` only (AC-15), defaults shown from `WORK_MODEL_DEFAULTS`; inline validation from
  `helpers.ts` `parseOwners(text)` (trim, drop blanks, dedupe, 1-39 chars, max 50; NF-7, EC-16); note that an
  empty list means today's behaviour (AC-4).
- Package / Type: client / ui
- Skills: react-best-practices, react-testing-library, frontend-architecture
- Owned paths: `client/src/vendor/ui/nav.ts`, `client/src/app/settings/[section]/_components/SettingsView/SettingsView.tsx`, `client/src/app/settings/[section]/_components/SettingsView/constants.ts`, `client/src/app/settings/[section]/_components/SettingsView/_components/SettingsWorkProfile/` (new: `SettingsWorkProfile.tsx`, `index.ts`, `helpers.ts`, `helpers.test.ts`, `styles.ts`, `SettingsWorkProfile.test.tsx`), `client/messages/en/settings.json`
- Covers: AC-1, AC-3, AC-15
- Depends-on: T1, C1
- Acceptance: helper tests (blanks, duplicates, 40 chars, 51 entries); component test: save sends
  `PUT /settings {work_owners:["SkillsTown"]}`, model pickers list only the mocked Anthropic models - verify with
  `cd client && pnpm typecheck && pnpm exec vitest run "src/app/settings/[section]/_components/SettingsView/_components/SettingsWorkProfile"`
- Gotchas: `nav.ts` is app config and may change; sidebar/section labels are plain strings there
  (`client/INSIGHTS.md:21`). Value imports from contracts need the webpack alias (already set) - open
  `/settings/work-profile` in a browser once (`client/INSIGHTS.md:8`). No `${{ }}` in messages (`client/INSIGHTS.md:31`).

### C3 Client: "Work profile" label on runs and traces
- Action: new shared component `src/components/work-profile-badge/` (`WorkProfileBadge.tsx`, `index.ts`,
  `helpers.ts` `remapText(run)`, tests) used by 2 routes: renders nothing for `personal`/missing (AC-23, EC-18);
  for `work` renders text "Work profile" and, when remapped, "configured X -> ran Y" (visible text, not colour
  only; `aria-label` from messages; contrast >= 4.5:1 with existing tokens, NF-6). Use it in `RunHistory.tsx`
  next to `{r.provider}/{r.model}` (`:184`) and in `TraceBody.tsx` config rows (`:48`). Strings in
  `messages/en/runs.json` (`workProfile.*`).
- Package / Type: client / ui
- Skills: react-best-practices, react-testing-library, frontend-architecture
- Owned paths: `client/src/components/work-profile-badge/` (new), `client/src/app/repos/[repoId]/pulls/[number]/_components/RunHistory/RunHistory.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/RunHistory/RunHistory.test.tsx` (additive cases), `client/src/components/run-trace-drawer/_components/TraceBody/TraceBody.tsx`, `client/src/components/run-trace-drawer/_components/TraceBody/TraceBody.test.tsx` (additive cases), `client/messages/en/runs.json`
- Covers: AC-22, AC-23, AC-24
- Depends-on: T1
- Acceptance: tests: work run with remap shows "Work profile" and "configured openrouter/deepseek/... -> ran
  anthropic/claude-sonnet-5-5" (found by `getByText`/`getByLabelText`); personal and old run (no fields) show no
  label - verify with
  `cd client && pnpm typecheck && pnpm exec vitest run src/components/work-profile-badge "src/app/repos/[repoId]/pulls/[number]/_components/RunHistory" src/components/run-trace-drawer`
- Gotchas: RunHistory uses the `prReview` namespace (`RunHistory.tsx:106`); the badge uses `runs`, so its test
  wrapper must load `runs` messages too. Per-run data comes from `usePrRuns` already loaded (`client/INSIGHTS.md:13`);
  no new request. Green token is `var(--ok)` (`client/INSIGHTS.md:27`).

## Parallel groups
[T1, T2] -> [T3, C1, C3] -> [T4a, C2] -> [T4b, T5, T11] -> [T6, T7, T8, T9, T12] -> [T10] -> [T13]

Single-agent order: T1, T2, T3, C1, C3, T4a, C2, T4b, T5, T11, T6, T7, T8, T9, T12, T10, T13.

## Testing strategy
- **server** (all unit, mocks only, `MockSecretsProvider` with fake tokens, counting `MockLLMProvider`s; no
  real keys, no network; AC-26, NF-1): new files `work-profile-contract`, `work-profile-helpers`,
  `work-profile-service`, `work-profile-github-routing`, `work-profile-llm-guard`, `repos-fork-sync`,
  `run-executor-work-profile`, `intent-work-profile`, `conventions-work-profile`, `brief-work-profile`,
  `eval-work-profile`, `eval-estimate-work-profile`, `ci-work-profile`, `settings-work-profile`,
  `work-profile-choke-point`, `work-profile-secrets` (`*.test.ts`), and `settings-work-profile.it.test.ts`.
  Gate: `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`; IT once at the end:
  `cd server && OPENROUTER_API_KEY= DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run .it.test`
  (blank OpenRouter key: `server/INSIGHTS.md:59`; the IT suites apply the new migration in their own containers).
- **client**: additive cases in `SettingsApiKeys.test.tsx`, `RunHistory.test.tsx`, `TraceBody.test.tsx`; new
  `SettingsWorkProfile` + `work-profile-badge` tests. Gate: `cd client && pnpm typecheck && pnpm test`.
- **NF-4**: existing tests are not edited, except one stub line in `server/test/ci-export-service.test.ts` (T11).
- **Live check (manual, after merge of all tasks):** one review on a real `SkillsTown` PR with an OpenRouter agent
  -> trace `anthropic / claude-sonnet-5-5`, profile `work`, remap shown; OpenRouter dashboard shows no new request.

## Risks & mitigations
- R1 **Existing repos start as `fork_check='pending'`, so with `work_owners` set they are work for LLM routing
  (fail safe) until synced.** Personal reviews would then run on Anthropic. Mitigation: T5 checks once on the
  next poll / PR list / refresh; Live Log shows the reason; Recommendation: poll each repo after deploy.
- R2 **NF-4 vs CI export:** the refusal needs a classification call, so the untyped container stub in
  `server/test/ci-export-service.test.ts:17` gets one `workProfile` line. All other suites stay unedited
  thanks to the `routeOf()` design. Accept or reject in review.
- R3 **AC-22 for intent:** intent has no run row and no trace of its own. The plan writes the profile and remap
  into the intent Live Log line, which is persisted in each review run's trace log (T7); brief records them
  in `BriefMeta` (T8). If a separate intent record is wanted, that is a spec change.
- R4 **Error envelope:** the app envelope is `{error:{code,message,details}}` (`server/src/app.ts:140`). The plan
  uses codes `WORK_PROFILE_VIOLATION` and `CONFIG` (only for the new `WorkConfigError`; old `ConfigError` keeps
  `config_error`) and puts `secret` in `details.secret`, not at top level as in the spec sketch.
- R5 **Token choice uses `work_owners` across all workspaces** (git adapter has no workspace id). Safe in this
  single-workspace app; wrong only if several workspaces had different lists.
- R6 **Cross-owner references** (a work PR body linking `other-owner/repo#1`) use the PR repo owner's client in
  intent (one client per resolve) and may 404; they are best-effort today too.
- R7 Parallel implementers typecheck the same branch; a red typecheck from a sibling task's half-done file is
  expected noise. Re-run after the group.
- R8 Out of scope, noted: `RoutedLlmProvider.embed` on Anthropic is unsupported; no caller today (EC-13).
  `onboarding` and `conformance` feature models have no caller today, so no call site to route.

## Traceability
| AC | Tasks | Tests |
|---|---|---|
| AC-1 | T1, T12, C2 | work-profile-contract.test.ts; settings-work-profile.it.test.ts; SettingsWorkProfile.test.tsx |
| AC-2 | T3 | work-profile-helpers.test.ts (mixed case, whitespace, blanks) |
| AC-2a | T2, T3, T5 | work-profile-helpers.test.ts (fork parent, pending/failed fail safe); repos-fork-sync.test.ts; work-profile-github-routing.test.ts (fork uses own owner's token) |
| AC-3 | T3, T4a, T4b, T12, C2 | work-profile-service.test.ts; work-profile-llm-guard.test.ts (owners change between calls); work-profile-github-routing.test.ts |
| AC-4 | T3, T4a, T4b | work-profile-helpers.test.ts; work-profile-github-routing.test.ts; full unit suite unchanged (NF-4) |
| AC-5 | T1, T4a | work-profile-github-routing.test.ts |
| AC-6 | T4a, T5, T7, T8, T11, T13 | repos-fork-sync.test.ts; intent-work-profile.test.ts; brief-work-profile.test.ts; ci-work-profile.test.ts; typecheck after T13 |
| AC-7 | T4a | work-profile-github-routing.test.ts (git getToken) |
| AC-8 | T4a, T5 | work-profile-github-routing.test.ts; repos-fork-sync.test.ts (clone job by URL owner) |
| AC-9 | T4a | work-profile-github-routing.test.ts (separate instances, new token after save) |
| AC-10 | T1, T12, C1 | settings-work-profile.test.ts; SettingsApiKeys.test.tsx |
| AC-11 | T4a, T5, T11 | work-profile-github-routing.test.ts (names GITHUB_TOKEN_WORK, no fallback) |
| AC-12 | T3, T4b, T6 | work-profile-helpers.test.ts; run-executor-work-profile.test.ts |
| AC-13 | T3, T4b, T6 | work-profile-llm-guard.test.ts; run-executor-work-profile.test.ts |
| AC-14 | T3, T4b, T7, T8 | intent-work-profile.test.ts; conventions-work-profile.test.ts; brief-work-profile.test.ts |
| AC-15 | T1, T3, T12, C2 | work-profile-contract.test.ts; work-profile-service.test.ts; SettingsWorkProfile.test.tsx |
| AC-16 | T4b, T6, T7, T8, T9, T13 | work-profile-llm-guard.test.ts (incl. embedder); run-executor-work-profile.test.ts; work-profile-choke-point.test.ts |
| AC-17 | T4b, T6, T7, T8, T9 | work-profile-llm-guard.test.ts; brief-work-profile.test.ts; eval-work-profile.test.ts |
| AC-18 | T3, T4b, T7 | work-profile-llm-guard.test.ts (personal); existing suites unchanged |
| AC-19 | T9, T10 | eval-work-profile.test.ts; eval-estimate-work-profile.test.ts |
| AC-20 | T11 | ci-work-profile.test.ts |
| AC-21 | T6 | run-executor-work-profile.test.ts (two agents) |
| AC-22 | T1, T2, T6, T7, T8, T9, C3 | run-executor-work-profile.test.ts; intent-work-profile.test.ts; brief-work-profile.test.ts; eval-work-profile.test.ts; WorkProfileBadge tests |
| AC-23 | T1, T2, T6, T8, T9, C3 | run-executor-work-profile.test.ts (personal); RunHistory.test.tsx / TraceBody.test.tsx (old run) |
| AC-24 | C3 | WorkProfileBadge.test.tsx; RunHistory.test.tsx; TraceBody.test.tsx |
| AC-25 | T4a, T12, T13, C1 | work-profile-secrets.test.ts; settings-work-profile.test.ts; SettingsApiKeys.test.tsx |
| AC-26 | T3, T4a, T4b, T13 | work-profile-helpers.test.ts; work-profile-github-routing.test.ts; work-profile-llm-guard.test.ts; work-profile-choke-point.test.ts |

## Red-flags check
- DAG ok: every `Depends-on` points to an earlier group; no cycles.
- Owned paths disjoint inside each group: `container.ts` is owned by T4a -> T4b -> T13 (sequential);
  `settings/routes.ts` by T1 -> T12 (sequential); `messages/en/settings.json` by C1 -> C2 (sequential);
  `eval/repository.ts` only T9; `pulls/routes.ts` only T5; `vendor/shared/adapters.ts` only T4a.
- Every AC covered: 27/27 (AC-1..AC-26 + AC-2a), each with at least one test.
- Do-not-touch respected: no edit of existing migrations (T2 only generates `0019_*`); no lock files, `.env`,
  `server/clones/`; shared contracts changed in both copies in T1 (adapters.ts server-only, allowed drift).
- Measurable: every task has a runnable command; no "clean/fast" wording without a check.

---

## Amendment 2026-12-19
Spec: specs/2026-12-19-per-owner-routing/spec.md (amended in e78bb94: AC-27..AC-35 new, AC-18 and AC-23
amended). Base: T1..T13, C1..C3 are done on `feat/per-owner-routing` (plus review fixes e7d622b, 51d9a60).
Mode: multi-agent recommended (4 tasks, at most 2 at once); single-agent order P1, P2, P4, P3.

### What the amendment changes (short)
While `work_owners` is non-empty, a **personal** context must also be locked: only `openrouter`. A
non-OpenRouter choice is remapped to `personal_models` (`review: anthropic/claude-sonnet-5-5`, `cheap:
deepseek/deepseek-v4-flash`); a remaining non-OpenRouter resolution throws `PERSONAL_PROFILE_VIOLATION`; a missing
`OPENROUTER_API_KEY` is a config error that names it. With `work_owners` empty nothing changes (AC-18, AC-4).
`NO_REPO_DATA` paths stay unrouted (AC-34; already true, `server/src/platform/container.ts:270`).

### Requirements added or amended (copied from the spec by id)
- AC-18 (amended 2026-12-19) While `work_owners` is empty, the studio shall resolve provider and model for every repo exactly as configured today (agent setting, feature-model setting, built-in defaults), with no remap in either direction; while `work_owners` is non-empty, personal repos follow AC-27..AC-31. (US-7, US-8)
- AC-23 (amended 2026-12-19) While a run is personal, its trace and run row shall show `personal` (or no profile field on runs created before this feature or while `work_owners` is empty) and the remap only when AC-28/AC-29 mapped it (AC-33). (US-5)
- AC-27 While `work_owners` is non-empty and an operation is in a personal context, the studio shall send every LLM call of that operation (review agents incl. multi-agent, intent, brief, conventions, eval run, eval batch, run-cost estimate) only through `openrouter`. (US-8)
- AC-28 When a review agent runs in a personal context while `work_owners` is non-empty, the studio shall keep the agent's model if its provider is `openrouter`, and otherwise run it on `openrouter` with the personal review default model (initial value `anthropic/claude-sonnet-5-5`). (US-8)
- AC-29 When a system feature runs in a personal context while `work_owners` is non-empty, the studio shall keep the feature's configured model if its provider is `openrouter`, and otherwise use `openrouter` with the personal cheap default (initial value `deepseek/deepseek-v4-flash`, the intent default today); conventions extraction uses the personal review default instead. (US-8)
- AC-30 The studio shall store two personal model defaults (`review` and `cheap`, each an OpenRouter model id) as non-secret settings with the initial values from AC-28 and AC-29, editable in Settings -> Work Profile next to the work defaults, offering only OpenRouter models. (US-8)
- AC-31 If, while `work_owners` is non-empty, any code path in a personal context resolves an LLM provider other than `openrouter` (`anthropic`, `openai`, including the embeddings provider), then the studio shall throw a distinct personal-profile violation error before any request is sent, and the run or feature shall end as failed with that error visible to the user. (US-8)
- AC-32 If an LLM call is needed in a personal context while `work_owners` is non-empty and `OPENROUTER_API_KEY` is not set, then the studio shall fail with a configuration error that names `OPENROUTER_API_KEY` and says the repo is personal, and shall not fall back to `ANTHROPIC_API_KEY` or any other provider. (US-8)
- AC-33 When a personal-context run finishes or fails after a mapping by AC-28 or AC-29, its trace config, its run-history row and the PR page / trace view label shall show profile `personal`, the effective provider and model, and the originally configured provider and model (remap "configured X -> ran Y"), with the same text and a11y rules as AC-24. (US-5, US-8)
- AC-34 The studio shall leave operations that carry no repo data (Settings "Test connection", listing provider models, price-book model list) unaffected by both profiles: they use the provider the user picked, with no remap and no guard. (US-7)
- AC-35 The personal mapping (AC-28, AC-29), the personal guard (AC-31) and the missing-OpenRouter-key error (AC-32) shall each be covered by unit tests that run without real keys or network, including a test that `work_owners` empty gives no remap in either direction (AC-18). (US-8)

### Current code the amendment builds on (read)
- `server/src/modules/work-profile/helpers.ts:107` `mapRoute`: personal returns the configured provider/model
  unchanged; `:37` `LlmRoute` has no flag that tells "owners non-empty".
- `server/src/modules/work-profile/service.ts:38` `resolveRoute` reads `{owners, models}` from
  `repository.workSettings` (`repository.ts:26`), which reads only `work_owners` and `work_models`.
- `server/src/platform/container.ts:266-299` `llm()`: work guard + `ANTHROPIC_API_KEY` check only;
  `:360-374` `embedder()`: blocks only work.
- `server/src/platform/llm-routing.ts:61` `RoutedLlmProvider.model()` already uses the route model when
  `remappedFrom` is set, so a personal remap needs no change there.
- **Gap for AC-27 / EC-23:** eval runs and estimates with only manual cases call the provider with NO context
  (`server/src/modules/eval/run-service.ts:207,246,319,457-459`, `estimate-service.ts:251-253`) and the
  default `llmFor` turns that into `NO_REPO_DATA` (`run-service.ts:181`, `estimate-service.ts:78`,
  `batch-service.ts:158`). So today they bypass routing; with owners set they must route as personal.
- Writers are already profile-generic: run rows/traces (`reviews/helpers.ts:14-48`), brief meta
  (`brief/service.ts:298`). Only the intent log line is work-only (`intent/service.ts:148`).
- Client: `WorkProfileBadge.tsx:24` and `helpers.ts` `remapText` return nothing for `personal`;
  `SettingsWorkProfile.tsx:25` loads only `useProviderModels("anthropic")`.

### P1 Contracts: personal model defaults and personal error codes
- Action: in `contracts/work-profile.ts` (both copies, identical): `PersonalModels` (same shape as
  `WorkModels`, OpenRouter ids), `PERSONAL_MODEL_DEFAULTS = { review: 'anthropic/claude-sonnet-5-5', cheap:
  'deepseek/deepseek-v4-flash' }`; `WorkProfileErrorCode` + `'PERSONAL_PROFILE_VIOLATION'`;
  `WorkProfileErrorDetails.secret` + `'OPENROUTER_API_KEY'`. In `contracts/platform.ts` (both copies):
  `SettingsKnown.personal_models` (default `PERSONAL_MODEL_DEFAULTS`). Additive only. Extend the contract test.
- Package / Type: server + client / backend (contracts)
- Skills: zod, typescript-expert
- Owned paths: `server/src/vendor/shared/contracts/work-profile.ts`, `client/src/vendor/shared/contracts/work-profile.ts`, `server/src/vendor/shared/contracts/platform.ts`, `client/src/vendor/shared/contracts/platform.ts`, `server/test/work-profile-contract.test.ts` (additive cases)
- Covers: AC-30, AC-31, AC-32
- Depends-on: - (T1 done)
- Acceptance: contract test: `SettingsUpdate` accepts `personal_models`, defaults equal the spec values, old
  payloads without `personal_models` still parse; sync test green; both packages typecheck - verify with
  `cd server && pnpm typecheck && pnpm exec vitest run test/work-profile-contract.test.ts test/vendor-shared-sync.test.ts` and `cd client && pnpm typecheck`
- Gotchas: use Write/Edit for vendor/shared, the guard blocks Bash on that path (`server/INSIGHTS.md:37`).

### P2 Server: personal mapping, mirror guard, OpenRouter key error
- Action:
  - `work-profile/constants.ts`: `PERSONAL_PROVIDER = 'openrouter'`, `PERSONAL_MODELS_KEY = 'personal_models'`.
  - `helpers.ts`: `LlmRoute.enforced?: boolean` (true while `work_owners` is non-empty; optional so existing
    route stubs in tests still compile); `mapRoute` gets optional `enforced` (default `false`) and
    `personalModels` (default `PERSONAL_MODEL_DEFAULTS`). Personal + enforced: keep `openrouter` + model, else
    `openrouter` + `personalModels[tier]` with `remappedFrom` (AC-28/29). Personal + not enforced: unchanged
    (AC-18). `parseWorkSettings` also returns `personalModels` with fallback.
  - `repository.ts` `workSettings`: also read `personal_models`. `service.ts` `resolveRoute`: pass
    `enforced: owners.length > 0` and `personalModels` (also for `repos: []`, manual cases).
  - `platform/errors.ts`: `PersonalProfileViolationError` (code `'PERSONAL_PROFILE_VIOLATION'`, 422).
  - `container.ts` `llm()`: after the work guard, `route.profile==='personal' && route.enforced &&
    route.provider!=='openrouter'` -> `PersonalProfileViolationError` before any adapter (AC-31); personal +
    enforced + no `overrides.llm.openrouter` + no `OPENROUTER_API_KEY` -> `WorkConfigError('OPENROUTER_API_KEY',
    "OPENROUTER_API_KEY is not configured; <repo> is a personal repo")`, never trying Anthropic (AC-32).
    `embedder()`: personal + enforced -> `PersonalProfileViolationError` (embeddings are OpenAI). `NO_REPO_DATA`
    path untouched (AC-34).
  - Tests: update the fake `resolveRoute` in `work-profile-llm-guard.test.ts:29-33` to pass
    `enforced: owners non-empty`; add cases for AC-28, AC-29 (cheap + conventions review tier), AC-31 (forced
    `anthropic` personal route, and `embedder`), AC-32, AC-34 (`llm('anthropic', NO_REPO_DATA)` with owners set
    returns the plain anthropic mock), AC-18 (owners empty: anthropic and openai personal stay as configured).
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert, security
- Owned paths: `server/src/modules/work-profile/constants.ts`, `server/src/modules/work-profile/helpers.ts`, `server/src/modules/work-profile/repository.ts`, `server/src/modules/work-profile/service.ts`, `server/src/platform/errors.ts`, `server/src/platform/container.ts`, `server/test/work-profile-helpers.test.ts`, `server/test/work-profile-service.test.ts`, `server/test/work-profile-llm-guard.test.ts`
- Covers: AC-18, AC-27, AC-28, AC-29, AC-30, AC-31, AC-32, AC-34, AC-35
- Depends-on: P1
- Acceptance: with owners `['skillstown']` and repo `me/api`: `anthropic` agent -> openrouter mock called with
  `anthropic/claude-sonnet-5-5`, 0 anthropic/openai calls (NF-8, EC-21); cheap tier openai -> `deepseek/deepseek-v4-flash`;
  openrouter agent keeps its model, no remap; forced personal `anthropic` route -> `PersonalProfileViolationError`,
  0 calls on all mocks; `embedder(personalCtx)` -> violation; no `OPENROUTER_API_KEY` -> message names it and says
  "personal repo", 0 anthropic calls (EC-22); owners empty -> no remap either way (EC-25); custom `personal_models`
  used; work cases still pass - verify with
  `cd server && pnpm typecheck && pnpm exec vitest run test/work-profile-helpers.test.ts test/work-profile-service.test.ts test/work-profile-llm-guard.test.ts test/work-profile-github-routing.test.ts`
- Gotchas: keep the guard before the override lookup, as for work (T4b). `WorkConfigError` keeps code `CONFIG`
  and `details.secret`; eval and brief already keep its message (`eval/run-service.ts:248`, T8).
  Personal cheap default `deepseek/deepseek-v4-flash` is a reasoning model: a capped brief call may need a repair
  attempt (`server/INSIGHTS.md:9`) - this is the spec default, see Risk A2.

### P3 Server call sites: eval always routed, intent personal log, test fakes
- Action:
  - Eval: always pass a routing context, also for runs/estimates with only manual cases
    (`evalLlmContext(ws, [], model)` -> personal). Make `ctx` required in the eval deps types
    (`run-service.ts:113`, `estimate-service.ts:30`, `batch-service.ts:70`) and drop the `ctx ?? NO_REPO_DATA`
    defaults (`run-service.ts:181`, `estimate-service.ts:78`, `batch-service.ts:158`). In `prepareRun` and
    `estimate`/`planRunAll`, probe with that context and freeze/price the effective route when the route is work
    or `enforced` (owners empty: config stays as before, no `profile`, AC-23). `execute` likewise.
  - `intent/service.ts:148`: write the profile log line also for a personal remap
    (`intent: profile personal - openrouter/<model> (configured <p>/<m>)`), nothing when there is no remap.
  - `work-profile-choke-point.test.ts:29`: the `NO_REPO_DATA` allowlist shrinks to `agents/service.ts` and
    `settings/routes.ts`.
  - Update the fake `resolveRoute` in `intent-work-profile.test.ts:26-30`, `brief-work-profile.test.ts:38-43`,
    `conventions-work-profile.test.ts:27-31` to pass `enforced` like the real service; add a personal-remap case to
    `run-executor-work-profile.test.ts` (row and trace show `personal` + remap, AC-33).
- Package / Type: server / backend + test
- Skills: onion-architecture, typescript-expert
- Owned paths: `server/src/modules/eval/run-service.ts`, `server/src/modules/eval/batch-service.ts`, `server/src/modules/eval/estimate-service.ts`, `server/src/modules/eval/helpers.ts`, `server/src/modules/intent/service.ts`, `server/test/eval-work-profile.test.ts`, `server/test/eval-estimate-work-profile.test.ts`, `server/test/intent-work-profile.test.ts`, `server/test/brief-work-profile.test.ts`, `server/test/conventions-work-profile.test.ts`, `server/test/run-executor-work-profile.test.ts`, `server/test/work-profile-choke-point.test.ts`
- Covers: AC-23, AC-27, AC-28, AC-29, AC-33, AC-35
- Depends-on: P2
- Acceptance: owners set + manual-only eval run on an `anthropic` agent -> frozen `provider:'openrouter'`,
  `model:'anthropic/claude-sonnet-5-5'`, `profile:'personal'`, `remapped_from` = configured, 0 anthropic calls (EC-23);
  estimate prices the effective OpenRouter model; owners empty + manual-only -> config without `profile`, as before;
  conventions on a personal repo with default `openai/gpt-5.4` -> openrouter `anthropic/claude-sonnet-5-5`; brief and
  intent on a personal repo with an openrouter model -> unchanged, no remap; full unit suite green - verify with
  `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`
- Gotchas: existing eval tests use `{} as Container` with injected `llm` stubs that ignore the 2nd argument
  (`server/test/eval-run-service.test.ts:154`, `eval-estimate-service.test.ts:79`); they stay green. Do not touch
  server code while a live eval run is running (`server/INSIGHTS.md:15`).

### P4 Client: personal defaults in Settings, badge for personal remap
- Action:
  - `SettingsWorkProfile`: a "Personal defaults (OpenRouter)" group next to the work defaults: two
    `SearchableSelect`s for `personal_models.review/cheap` fed only by `useProviderModels("openrouter")`,
    defaults from `PERSONAL_MODEL_DEFAULTS`, save with `useUpdateSettings({ personal_models })` (AC-30). Short note:
    these apply only while work owners are set.
  - `work-profile-badge`: `remapText` and `WorkProfileBadge` also render for `profile: 'personal'` WITH a remap:
    label "Personal profile" + "configured X -> ran Y", aria text from messages (AC-33, NF-6). Personal without
    remap and old runs still render nothing (AC-23). No change needed in `RunHistory.tsx` / `TraceBody.tsx`
    (they already pass `profile`, provider, model and remap, `RunHistory.tsx:190`, `TraceBody.tsx:56`).
  - Messages: `runs.json` `personalProfile.*`; `settings.json` personal model labels.
- Package / Type: client / ui
- Skills: react-best-practices, react-testing-library, frontend-architecture
- Owned paths: `client/src/app/settings/[section]/_components/SettingsView/_components/SettingsWorkProfile/` (`SettingsWorkProfile.tsx`, `SettingsWorkProfile.test.tsx`, `styles.ts`), `client/src/components/work-profile-badge/` (`WorkProfileBadge.tsx`, `helpers.ts`, `helpers.test.ts`, `WorkProfileBadge.test.tsx`), `client/messages/en/runs.json`, `client/messages/en/settings.json`
- Covers: AC-30, AC-33
- Depends-on: P1
- Acceptance: Settings test: personal pickers list only the mocked OpenRouter models; picking one sends
  `PUT /settings {personal_models:{...}}`. Badge tests: personal run remapped from `anthropic/claude-sonnet-5-5` shows
  "Personal profile" and "configured anthropic/claude-sonnet-5-5 -> ran openrouter/anthropic/claude-sonnet-5-5"
  (by text and by label); personal without remap and old runs show nothing - verify with
  `cd client && pnpm typecheck && pnpm exec vitest run src/components/work-profile-badge "src/app/settings/[section]/_components/SettingsView/_components/SettingsWorkProfile" "src/app/repos/[repoId]/pulls/[number]/_components/RunHistory" src/components/run-trace-drawer`
- Gotchas: the Settings test now needs two `useProviderModels` responses (anthropic and openrouter); mock by
  provider. `pnpm test -- <path>` does not filter (`client/INSIGHTS.md:24`). No `${{ }}` in messages
  (`client/INSIGHTS.md:31`).

### Parallel groups (amendment)
[P1] -> [P2, P4] -> [P3]

### Existing tests whose expectations change (intended, only while `work_owners` is non-empty)
| Test | Today | After | Task |
|---|---|---|---|
| `server/test/work-profile-llm-guard.test.ts:69` "personal keeps provider and model" (owners `skillstown`, `openai`) | openai, configured model | openrouter + `anthropic/claude-sonnet-5-5`, remap set | P2 |
| `server/test/conventions-work-profile.test.ts:75` personal repo (default `openai/gpt-5.4`) | openai `gpt-5.4`, scan `openai/gpt-5.4` | openrouter `anthropic/claude-sonnet-5-5`, scan `openrouter/anthropic/claude-sonnet-5-5`, 0 openai calls | P3 |
| `server/test/eval-work-profile.test.ts:145` "only manual cases ... no ctx passed" | no ctx | ctx with `repos: []`; with owners set the config freezes `profile:'personal'` + remap for a non-OpenRouter agent | P3 |
| `server/test/eval-estimate-work-profile.test.ts:91` "manual-only ... no ctx passed" | no ctx | ctx with `repos: []` | P3 |
| `server/test/work-profile-choke-point.test.ts:29` `NO_REPO_DATA` allowlist | 5 files incl. 3 eval services | `agents/service.ts`, `settings/routes.ts` | P3 |
| `client/src/components/work-profile-badge/helpers.test.ts:15` personal with remap -> `null` | null | remap text | P4 |

Unchanged (configured provider is already `openrouter`, or owners are empty), but their fakes gain
`enforced`: `intent-work-profile.test.ts:80`, `brief-work-profile.test.ts:118`, `work-profile-helpers.test.ts:84`,
`work-profile-service.test.ts:28,80`, `run-executor-work-profile.test.ts:131` (stubbed route).
`WorkProfileBadge.test.tsx:45`, `RunHistory.test.tsx:113`, `TraceBody.test.tsx:103` stay as they are (personal
without remap). NF-4 still holds: with `work_owners` empty no existing test changes.

### Risks (amendment)
- A1 With owners set, personal repos whose `fork_check` is still `pending`/`failed` are work (fail safe, R1) and go
  to Anthropic; only checked personal repos get the OpenRouter lock. Poll each repo once.
- A2 The personal cheap default `deepseek/deepseek-v4-flash` is a reasoning model. Risk Brief (default
  `openai/gpt-4.1`) on a personal repo now remaps to it and may need a repair attempt
  (`server/INSIGHTS.md:9`). The owner can pick another model in Settings -> Work Profile.
- A3 Conventions default `openai/gpt-5.4` now runs as `openrouter/anthropic/claude-sonnet-5-5` on personal repos;
  the cost moves to OpenRouter billing and is priced by the price book.
- A4 `LlmRoute.enforced` is optional so route stubs keep compiling; only `WorkProfileService.resolveRoute` sets it,
  so a missing flag can only come from a test stub.

### Traceability (amendment)
| AC | Tasks | Tests |
|---|---|---|
| AC-18 (amended) | P2 | work-profile-llm-guard.test.ts (owners empty: no remap either way); work-profile-helpers.test.ts |
| AC-23 (amended) | P3, P4 | eval-work-profile.test.ts (owners empty: no profile); WorkProfileBadge.test.tsx (personal without remap) |
| AC-27 | P2, P3 | work-profile-llm-guard.test.ts; eval-work-profile.test.ts; eval-estimate-work-profile.test.ts; conventions-work-profile.test.ts |
| AC-28 | P2, P3 | work-profile-helpers.test.ts; work-profile-llm-guard.test.ts; run-executor-work-profile.test.ts |
| AC-29 | P2, P3 | work-profile-helpers.test.ts; conventions-work-profile.test.ts; intent-work-profile.test.ts |
| AC-30 | P1, P2, P4 | work-profile-contract.test.ts; work-profile-service.test.ts; SettingsWorkProfile.test.tsx |
| AC-31 | P1, P2 | work-profile-llm-guard.test.ts (forced personal anthropic, embedder) |
| AC-32 | P1, P2 | work-profile-llm-guard.test.ts (no OPENROUTER_API_KEY) |
| AC-33 | P3, P4 | run-executor-work-profile.test.ts (personal remap); WorkProfileBadge.test.tsx; helpers.test.ts |
| AC-34 | P2 | work-profile-llm-guard.test.ts (NO_REPO_DATA with owners set); work-profile-choke-point.test.ts |
| AC-35 | P2, P3 | all of the above run without keys or network |

### Red-flags check (amendment)
- DAG ok: P1 -> P2 -> P3; P4 needs only P1.
- Owned paths disjoint inside a group: P2 (work-profile module, errors, container, 3 work-profile tests) and P4
  (client only) share nothing. P3 runs alone after P2.
- AC covered: 11/11 amended or new (AC-18, AC-23, AC-27..AC-35); whole spec 36/36.
- Do-not-touch respected: no DB change, no migration (settings are key/value rows); contracts changed in both copies in P1.
