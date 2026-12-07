# Intent Layer - Development Plan

## Overview
A cheap-model step derives a PR's purpose and scope (`{ intent, in_scope, out_of_scope }`) from the PR
title + body + referenced issues/plans/pages + changed files with hunk `@@` headers only (no code lines),
logs the estimated token savings vs the full diff, stores it per PR, exposes it via a compute/recompute
route (lazily computed when the PR Overview opens), shows it as an Intent card, and injects it into every
review agent's prompt with a scope-discipline rule. Request: caller brief (agreed with the user), design
reference `origin/lesson-3-lab/intent-layer-finish` (`docs/plans/intent-layer.md` there). This plan is
written against OUR HEAD (`lab/l03-subagents`), which additionally has the L02 Skills + Conventions modules
and differs from the reference in the places called out below.

### Where our branch differs from the reference (verified in HEAD)
- No SSRF-safe URL fetcher exists here: our skill import is a file upload, not a URL fetch
  (`server/src/modules/skills/helpers.ts:217`, `server/src/modules/skills/routes.ts` has no `fetch`);
  a grep for `AbortSignal.timeout|isPrivate|169\.254` in `server/src` finds nothing. The guarded fetcher
  must be PORTED from the reference branch (`server/src/platform/public-fetch.ts`,
  `server/src/adapters/http/web-fetch.ts`, `server/test/public-fetch.test.ts` there), not "extracted".
- The client feature-model mirror is `client/src/lib/feature-models.ts:13` (not `lib/utils/featureModels.ts`).
- Server tests live in `server/test/*.test.ts` (e.g. `server/test/conventions-service.test.ts`),
  reviewer-core tests in `reviewer-core/test/*.test.ts`.
- i18n namespaces are auto-loaded per file (`client/src/i18n/request.ts:16-24`), so the card gets its own
  `client/messages/en/intent.json` - no edit to a shared messages file.
- New shared contracts in this repo are imported by subpath and the barrel stays untouched
  (`server/src/vendor/shared/contracts/conventions.ts:7`, `server/src/modules/conventions/routes.ts:8`).

### Vendor-rule conflict - resolved without editing existing `vendor/shared` files
| Reference did | We do instead |
|---|---|
| Edited `contracts/platform.ts` `FEATURE_MODELS[review_intent]` default (`platform.ts:51-57`) | NEW `contracts/intent-layer.ts` (both copies) exports `REVIEW_INTENT_DEFAULT_MODEL`; the server applies it in `modules/settings/feature-models.ts:21-23` (`DEFAULTS` map, not vendor) and the client mirror `client/src/lib/feature-models.ts:22-27` (not vendor) reads the same constant. |
| Added `WebFetchClient` to `vendor/shared/adapters.ts` + barrel | NEW `contracts/web-fetch.ts` (both copies), imported as `@devdigest/shared/contracts/web-fetch.js`; `adapters.ts` and `index.ts` untouched. |
| `PromptAssembly` would need an `intent` field (`contracts/trace.ts:39-52`) | Not added: the intent block is visible in `assembly.user`; no vendor edit. |

Side effect: `FEATURE_MODELS[review_intent].defaultModel` in the vendor file keeps saying `gpt-4.1` while
the effective default is DeepSeek - see Risks and Decision D1.

## Requirements
- **R1** Intent classifier: one `llm.completeStructured` call with the existing `Intent` schema
  (`server/src/vendor/shared/contracts/brief.ts:9-14`). Input = PR title + body + linked issue(s) +
  changed file paths with their hunk `@@` header lines. No added/removed/context code line
  (a line starting with `+`, `-` or space, other than `+++`/`---`) is ever in the model input.
- **R2** Each computation logs the estimated token savings: tokens of the full diff vs tokens of the actual
  classifier input, plus reference bytes. Counted with the container tokenizer
  (`server/src/platform/container.ts:136-140`); log line contains `saved`.
- **R3** Intent is stored per PR in `pr_intent` via the existing `ReviewRepository.upsertIntent/getIntent`
  (`server/src/modules/reviews/repository.ts:131-137`); no migration. Recompute overwrites it.
- **R4** `GET /pulls/:id/intent` returns the stored intent or computes + stores it (lazy);
  `POST /pulls/:id/intent/recompute` always recomputes. Both return `PrIntentRecord`
  (`server/src/vendor/shared/contracts/review-api.ts:60`). The PR Overview loads the GET.
- **R5** A review run computes intent ONCE (only if none is stored) before the agent loop and passes it to
  every agent's `reviewPullRequest`; reviewer-core renders an `## Intent` section whose data is wrapped by
  `wrapUntrusted('intent', ...)` and whose trusted rule says: "Do not comment outside the intent scope. If
  a serious problem is out of scope, produce ONE signal finding for it, not twenty." Intent failure never
  fails a run; no intent -> prompt byte-identical to today.
- **R6** Intent card on the PR Overview tab: summary (quote), IN SCOPE list (check icon), OUT OF SCOPE list
  (x icon), Recompute button with loading state; loading and error states; all text from
  `messages/en/intent.json`.
- **R7** `review_intent` default = `openrouter` / `deepseek/deepseek-v4-flash`; a workspace override in
  Settings still wins (`server/src/modules/settings/feature-models.ts:51-57`); the Settings page shows the
  new default.
- **R8** Hermetic tests (LLM/GitHub/git/web stubbed, no DB): input shaping, savings log, references, web
  fetch guards, service compute/recompute, run injection, prompt slot; client test for the card. `typecheck`
  green in server, client, reviewer-core, e2e; unit suites green (Windows legacy failures excepted, see
  Testing strategy).
- **R9** Graceful degradation: empty/missing body and no issue/reference still produce a non-empty
  best-effort intent from title + paths + hunk headers; the call is never skipped and does not throw for
  sparse input. The system prompt says so explicitly.
- **R10** Reference resolution from the PR body, best-effort, never failing the computation:
  (a) repo-relative files (`*.md|*.mdx|*.txt`, markdown links or bare paths) read from the local clone via
  `GitClient.readFile`, rejecting `..`, absolute, drive-letter, backslash and URL-ish paths before the call
  (the adapter re-checks with realpath: `server/src/adapters/git/simple-git.ts:267-274`);
  (b) GitHub `#N`, `closes|fixes|resolves #N`, and `https://github.com/<o>/<r>/(issues|pull)/<N>` - all
  matches, de-duplicated, capped; fetched via `getIssue` (fallback `getPullRequest`);
  (c) other `https://` URLs via a NEW `WebFetchClient` port + adapter: HTTPS only, no credentials in URL,
  private/loopback/link-local/metadata addresses blocked at connect time (DNS checked), redirects
  re-validated, 10 s timeout, 100 KB cap, `text/*` only; disabled by `INTENT_EXTERNAL_FETCH_ENABLED=false`.
  Every reference is wrapped `wrapUntrusted('ref:<kind>:<source>', ...)`; a total reference budget
  (12 000 chars) truncates with a logged message.

## Affected modules & contracts
- **server**
  - new `src/modules/intent/` - `constants.ts`, `helpers.ts`, `references.ts`, `classifier.ts`,
    `service.ts`, `routes.ts`; register in `src/modules/index.ts:11,36`.
  - new `src/adapters/http/public-fetch.ts`, `src/adapters/http/web-fetch.ts`; wire in
    `src/platform/container.ts` (getter + `ContainerOverrides.webFetch`), flag in `src/platform/config.ts`,
    `MockWebFetchClient` in `src/adapters/mocks.ts`.
  - `src/modules/settings/feature-models.ts` - apply the new `review_intent` default.
  - `src/modules/reviews/run-executor.ts` - compute-once + pass `intent` to each agent.
- **reviewer-core** - `src/prompt.ts` (`PromptParts.intent`, `## Intent` section),
  `src/review/run.ts` (`ReviewInput.intent` -> `promptParts`, `run.ts:44-93,130-139`).
- **client** - `src/lib/hooks/intent.ts` (+ export in `src/lib/hooks/index.ts`), new
  `OverviewTab/_components/IntentCard/`, `OverviewTab.tsx` (new `prId` prop), `page.tsx:146`,
  `messages/en/intent.json`, `src/lib/feature-models.ts:22-27`.
- **e2e** - no change; typecheck only.
- **New shared contracts (identical copies in `server/src/vendor/shared/contracts/` and
  `client/src/vendor/shared/contracts/`)**
  - `intent-layer.ts`: `REVIEW_INTENT_DEFAULT_MODEL = { provider: 'openrouter', model: 'deepseek/deepseek-v4-flash' } as const`
    (no imports, so it is safe as a client VALUE import - see `client/src/lib/feature-models.ts:6-11`
    and client INSIGHTS "extensionAlias" entry).
  - `web-fetch.ts`: `export interface WebFetchClient { fetchText(url: string): Promise<string> }` and
    `WEB_FETCH_MAX_BYTES = 100_000`, `WEB_FETCH_TIMEOUT_MS = 10_000`.
  - Reused unchanged: `Intent` (`brief.ts:9`), `PrIntentRecord` (`review-api.ts:60`), `DiffHunk`/`UnifiedDiff`
    (`adapters.ts:175-188`), `GitClient.readFile` (`adapters.ts:226`), `GitHubClient.getIssue/getPullRequest`
    (`adapters.ts:145,164`).

## Architecture
Onion placement (server):
- Domain (pure): `intent/constants.ts` (caps, budget, rule text is NOT here - it lives in reviewer-core),
  `intent/helpers.ts` (hunk-header extraction, input builder, reference parser, path guard, budget,
  savings math + log line, `toIntentRecord`).
- Application: `intent/references.ts` (resolve parsed refs through injected ports), `intent/classifier.ts`
  (one `completeStructured` call through an injected `LLMProvider`), `intent/service.ts` (orchestration).
- Infrastructure: `adapters/http/*` (only place doing outbound HTTP), container wiring, existing
  `ReviewRepository` (reused via `container.reviewRepo`, `container.ts:107-109`).
- Delivery: `intent/routes.ts` - `getContext` + one service call per route.
- `reviews/run-executor.ts` imports `IntentService` from `../intent/service.js` (module-to-module
  application import, same precedent as `conventions/service.ts:17` importing `../settings/feature-models.js`).
  No import cycle: `intent/service.ts` imports `reviews/diff-loader.js` only, which never imports the executor.

```mermaid
flowchart LR
  subgraph Delivery
    R[intent/routes.ts GET + POST recompute]
  end
  subgraph Application
    S[IntentService getOrCompute / recompute / ensureForRun]
    RF[references.ts resolveReferences]
    C[classifier.ts classifyIntent]
    X[reviews/run-executor.ts]
  end
  subgraph Domain
    H[intent/helpers.ts parse, shape, budget, savings]
  end
  subgraph Infra
    RR[(ReviewRepository pr_intent)]
    DL[reviews/diff-loader loadDiff]
    G[GitClient readFile]
    GH[GitHubClient getIssue]
    W[WebFetchClient adapter]
    L[LLMProvider review_intent model]
  end
  R --> S
  X -->|once, if missing| S
  S --> RR
  S --> DL
  S --> RF --> H
  RF --> G
  RF --> GH
  RF --> W
  S --> C --> H
  C --> L
  X -->|intent per agent| RC[reviewer-core reviewPullRequest -> assemblePrompt ## Intent]
```

Lifecycle of one computation (`IntentService.compute`): load pull (`ReviewRepository.getPull`,
`repository.ts:31`, `NotFoundError` if absent) -> repo row (`getRepo`, `repository.ts:35`) -> diff
(`loadDiff`, `server/src/modules/reviews/diff-loader.ts:12-18`, or the pre-loaded run diff) ->
`parseReferences(pull.body)` -> `resolveReferences` (github client via `container.github().catch(() => null)`,
`container.ts:161-168`; webFetch `null` when the flag is off) -> `resolveFeatureModel(..., 'review_intent')`
-> `container.llm(provider)` -> `classifyIntent` -> log savings -> `upsertIntent` -> `PrIntentRecord`.
Concurrent computations for one PR share one in-flight promise (module-level `Map<prId, Promise>`), so a
double GET (React StrictMode / Overview + run) makes one LLM call.

## Tasks

### T1 New shared contracts: default model + WebFetchClient port
- Action: Create `contracts/intent-layer.ts` exporting `REVIEW_INTENT_DEFAULT_MODEL` (typed literal, no
  imports) and `contracts/web-fetch.ts` exporting the `WebFetchClient` interface + `WEB_FETCH_MAX_BYTES`,
  `WEB_FETCH_TIMEOUT_MS`. Header comment in each: "Import via `@devdigest/shared/contracts/<file>(.js)` -
  the shared barrel is untouched" (same as `contracts/skills.ts:7`). Server and client copies must be
  byte-identical. Do not touch `index.ts`, `adapters.ts`, `platform.ts`.
- Package / Type: server + client / backend
- Skills: zod, typescript-expert, onion-architecture
- Owned paths: `server/src/vendor/shared/contracts/intent-layer.ts` (new),
  `client/src/vendor/shared/contracts/intent-layer.ts` (new),
  `server/src/vendor/shared/contracts/web-fetch.ts` (new),
  `client/src/vendor/shared/contracts/web-fetch.ts` (new)
- Depends-on: -
- Acceptance: both packages typecheck; copies identical - verify with
  `cd server && pnpm typecheck` ; `cd client && pnpm typecheck` ;
  `git diff --no-index --exit-code server/src/vendor/shared/contracts/intent-layer.ts client/src/vendor/shared/contracts/intent-layer.ts`
  (same for `web-fetch.ts`); `git status --short server/src/vendor client/src/vendor` lists only the 4 new files.
- Gotchas: client compiles vendor values through webpack `extensionAlias` (client INSIGHTS 2026-12-02); keep
  these files import-free so no `.js` specifier is involved.

### T2 reviewer-core: `intent` prompt slot with the scope rule
- Action: In `reviewer-core/src/prompt.ts` add `intent?: Intent` (type import from `@devdigest/shared`) to
  `PromptParts` (`prompt.ts:39-73`) and export `INTENT_SCOPE_RULE` (the trusted rule text from R5). In
  `assemblePrompt` (`prompt.ts:85-141`), when `parts.intent` has a non-blank `intent` string, push
  `## Intent\n${INTENT_SCOPE_RULE}\n${wrapUntrusted('intent', formatted)}` immediately before
  `## Diff to review` (after the Callers section, `prompt.ts:115-120`). `formatted` =
  `Intent: …\nIn scope:\n- …\nOut of scope:\n- …`. The rule is OUTSIDE the untrusted block (an instruction
  inside it would be ignored by `INJECTION_GUARD`, `prompt.ts:16-28`). Do not change `PromptAssembly`
  (vendor `trace.ts:39-52`). In `src/review/run.ts` add `intent?: Intent` to `ReviewInput` (`run.ts:44-93`)
  and to `promptParts` (`run.ts:130-139`) so both single-pass and map-reduce chunks (`run.ts:172`) get it.
  Export `INTENT_SCOPE_RULE` from `src/index.ts` only if the server needs it (it does not; skip).
- Package / Type: reviewer-core / core
- Skills: typescript-expert, security
- Owned paths: `reviewer-core/src/prompt.ts`, `reviewer-core/src/review/run.ts`
- Depends-on: -
- Acceptance: `cd reviewer-core && npm run typecheck && npm test` green (existing `test/prompt.test.ts`
  unchanged and passing proves omit-when-absent); `cd server && pnpm typecheck` green (server compiles
  reviewer-core source via alias, `server/tsconfig.json` paths).
- Gotchas: reviewer-core stays pure (`reviewer-core/AGENTS.md` Rules); the existing guard text says stated
  intent can never turn a real defect into zero findings - the ONE-signal-finding rule is consistent with
  that, do not weaken the guard.

### T3 Guarded web fetch: port + adapter + container + config flag + mock
- Action: Port from `origin/lesson-3-lab/intent-layer-finish` (read with `git show`):
  (1) `server/src/adapters/http/public-fetch.ts` = reference `server/src/platform/public-fetch.ts`
  (node `https`/`dns`/`net.BlockList` only, connect-time address check, manual redirects max 5, HTTPS only,
  no URL credentials; exports `fetchPublicUrl`, `isBlockedAddress`, `BlockedHostError`). It lives in
  `adapters/` because only the adapter does outbound I/O.
  (2) `server/src/adapters/http/web-fetch.ts`: `class GuardedWebFetchClient implements WebFetchClient`
  (port from `@devdigest/shared/contracts/web-fetch.js`), logic as the reference `WebFetchAdapter`
  (https check, hostname pre-check, `fetchPublicUrl(url, AbortSignal.timeout(WEB_FETCH_TIMEOUT_MS))`,
  `res.ok`, `content-type` starts with `text/`, streamed byte cap `WEB_FETCH_MAX_BYTES`); throws
  `ValidationError` (`server/src/platform/errors.ts:25`).
  (3) `container.ts`: `private _webFetch?`, `get webFetch(): WebFetchClient` (pattern of `get git()`,
  `container.ts:91-97`), `ContainerOverrides.webFetch?: WebFetchClient` (`container.ts:41-55`).
  (4) `config.ts`: `INTENT_EXTERNAL_FETCH_ENABLED: z.string().optional()` in `EnvSchema` and
  `externalFetchEnabled: boolean` in `AppConfig`, `= parsed.INTENT_EXTERNAL_FETCH_ENABLED !== 'false'`
  (pattern `repoIntelEnabled`, `config.ts:28,77,106`).
  (5) `mocks.ts`: `MockWebFetchClient implements WebFetchClient` with `opts.pages: Record<url,string>`,
  `opts.fail?: Set<url>`, a `calls: string[]` log; unknown URL -> throws.
- Package / Type: server / backend
- Skills: onion-architecture, security, typescript-expert
- Owned paths: `server/src/adapters/http/public-fetch.ts` (new), `server/src/adapters/http/web-fetch.ts` (new),
  `server/src/platform/container.ts`, `server/src/platform/config.ts`, `server/src/adapters/mocks.ts`
- Depends-on: T1
- Acceptance: `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` green
  (no new failures vs main); behaviour tests in T14.
- Gotchas: no new npm dependency (lock files are do-not-touch); `AppConfig` gains a required field - only
  `loadConfig` builds full configs (`config.ts:80`), tests that cast partial configs
  (`server/test/repo-intel-facade-degraded.test.ts:24`) are unaffected. Never log fetched content or URLs
  with query strings at info level.

### T4 Effective `review_intent` default = DeepSeek V4 Flash (server + client mirror)
- Action: In `server/src/modules/settings/feature-models.ts` build `DEFAULTS` (`:21-23`) from
  `FEATURE_MODELS` and then override `review_intent` with `REVIEW_INTENT_DEFAULT_MODEL`
  (`@devdigest/shared/contracts/intent-layer.js`), with a comment explaining why the vendor registry value
  is superseded. In `client/src/lib/feature-models.ts` set the `review_intent` entry's
  `defaultProvider/defaultModel` from the client copy of `REVIEW_INTENT_DEFAULT_MODEL`
  (`@devdigest/shared/contracts/intent-layer`).
- Package / Type: server + client / backend
- Skills: typescript-expert, onion-architecture
- Owned paths: `server/src/modules/settings/feature-models.ts`, `client/src/lib/feature-models.ts`
- Depends-on: T1
- Acceptance: `defaultFeatureModel('review_intent')` returns `{ provider: 'openrouter', model: 'deepseek/deepseek-v4-flash' }`
  and an override row still wins (tested in T15); `cd server && pnpm typecheck` ; `cd client && pnpm typecheck && pnpm test`.
- Gotchas: `deepseek/deepseek-v4-flash` is priced by the live OpenRouter PriceBook (`container.ts:148-159`);
  without `OPENROUTER_API_KEY` `container.llm('openrouter')` throws `ConfigError` (`container.ts:211-212`) -
  callers must degrade (T8/T10).

### T5 Intent domain helpers (pure)
- Action: Create `server/src/modules/intent/constants.ts` (`MAX_GITHUB_REFS = 5`, `MAX_URL_REFS = 3`,
  `MAX_FILE_REFS = 5`, `REFERENCE_BUDGET_CHARS = 12_000`, `REF_FILE_EXTS = ['.md','.mdx','.txt']`,
  `MAX_BODY_CHARS = 4_000`, `MAX_ISSUE_BODY_CHARS = 2_000`) and `helpers.ts` with pure functions:
  - `hunkHeadersByFile(diff: UnifiedDiff): { path: string; headers: string[] }[]` - walk `diff.raw`,
    track the current file from `+++ b/<path>` / `diff --git` lines, keep only lines starting with `@@`;
    fallback for a file with no raw headers: rebuild `@@ -oldStart,oldLines +newStart,newLines @@` from
    `diff.files[].hunks` (`adapters.ts:175-183`). Never returns a `+`/`-`/space code line.
  - `buildIntentMessages(input: { title; body; references: ResolvedReference[]; files })`: returns
    `ChatMessage[]` - a system message (data-only rule; "if description, issue and references are absent,
    infer intent and scope from the title, file paths and hunk headers; never return an empty intent;
    when a description/issue/plan is present, prefer it") and a user message with sections
    `## PR title`, `## PR description` (only if non-blank, truncated, `wrapUntrusted('pr-description')`),
    `## Referenced issues, plans and pages` (only if any; each `wrapUntrusted('ref:<kind>:<source>')`),
    `## Changed files (hunk headers only)` (always; wrapped `wrapUntrusted('changed-files')`). Import
    `wrapUntrusted` from `../../platform/prompt.js` (`server/src/platform/prompt.ts:6-11`).
  - `parseReferences(body: string | null, repo: RepoRef): ParsedRef[]` with kinds `repo-file | github | url`;
    github: same-repo `#N` / `closes|fixes|resolves #N` and full github issue/pull URLs (other repos keep
    their owner/name); every match, de-duplicated by `owner/name#N`, capped; url: other `https://` links
    (http:// dropped), de-duplicated, capped; repo-file: markdown link targets or bare tokens ending in an
    allowed extension that pass `isSafeRepoPath`.
  - `isSafeRepoPath(p)`: false for empty, absolute (`/`, `\`, `C:`), any `..` segment, backslashes, `:`,
    NUL, `~`, a scheme; strips a leading `./`.
  - `applyReferenceBudget(refs, budget)`: keeps order, truncates the item that crosses the budget with
    `\n…[truncated]`, drops the rest; returns `{ refs, truncated: boolean, droppedCount }`.
  - `tokenSavings(fullDiff: string, input: string, count: (s: string) => number)` ->
    `{ fullDiffTokens, inputTokens, savedTokens, savedPct }` and `savingsLogLine(s, refsChars)` ->
    `intent: input ~X tok vs full diff ~Y tok - saved ~Z (P%); references N chars` (contains `saved`).
  - `toIntentRecord(prId, intent): PrIntentRecord`.
  - Types `ParsedRef`, `ResolvedReference = { kind; source; content }` exported from here.
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert, security
- Owned paths: `server/src/modules/intent/constants.ts` (new), `server/src/modules/intent/helpers.ts` (new)
- Depends-on: -
- Acceptance: `cd server && pnpm typecheck`; behaviour asserted in T13 (`server/test/intent-helpers.test.ts`).
- Gotchas: no Fastify/Drizzle/Container/I/O in helpers (onion ring 1). `parseUnifiedDiff` output keeps
  `raw`; the mock diff fixture is in `server/src/adapters/mocks.ts:281-285` (useful for T13).

### T6 Reference resolver (best-effort, through ports)
- Action: Create `server/src/modules/intent/references.ts` exporting
  `resolveReferences(refs: ParsedRef[], deps: { repo: RepoRef; git: GitClient; github: GitHubClient | null; webFetch: WebFetchClient | null; log?: IntentLog }): Promise<{ refs: ResolvedReference[]; truncated: boolean }>`
  where `IntentLog = { info(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void }`
  (pino-compatible; exported from here). Per kind, each in its own try/catch (skip + `log.warn` with the
  error message, never the content): repo-file -> re-check `isSafeRepoPath`, `git.readFile(repo, path)`,
  skip empty; github -> `github.getIssue`, on error `github.getPullRequest` (title + body), skipped when
  `github` is null; url -> `webFetch.fetchText`, skipped (one info log) when `webFetch` is null. Apply
  `applyReferenceBudget`; when truncated, `log.info({ budget, droppedCount }, 'intent: references truncated …')`.
  Never throws.
- Package / Type: server / backend
- Skills: onion-architecture, security, typescript-expert
- Owned paths: `server/src/modules/intent/references.ts` (new)
- Depends-on: T1, T5
- Acceptance: `cd server && pnpm typecheck`; behaviour in T13 (`server/test/intent-references.test.ts`).
- Gotchas: `GitClient.readFile` throws if the clone is missing (`simple-git.ts:270` realpath) - caught.
  Mock `readFile` returns `''` for unknown paths (`mocks.ts:293-295`) - treat empty as "not found".

### T7 Classifier (one structured LLM call)
- Action: Create `server/src/modules/intent/classifier.ts` exporting
  `classifyIntent(opts: { title; body: string | null; references: ResolvedReference[]; diff: UnifiedDiff; llm: LLMProvider; model: string; countTokens: (s: string) => number })`
  -> `{ intent: Intent; savings; messages }`. Builds messages with `buildIntentMessages` +
  `hunkHeadersByFile`, calls `llm.completeStructured({ model, schema: Intent, schemaName: 'Intent', messages, temperature: 0.1 })`
  (pattern: `server/src/modules/conventions/service.ts:99` + `completeStructured`, `adapters.ts:86`),
  computes `tokenSavings(diff.raw, <joined message contents>, countTokens)`. If the model returns a blank
  `intent`, replace it with a deterministic fallback from the title (`"<title>"` + file count) so R9's
  "never empty" holds. Does not log (the service logs), does not catch LLM errors.
- Package / Type: server / backend
- Skills: zod, onion-architecture, typescript-expert
- Owned paths: `server/src/modules/intent/classifier.ts` (new)
- Depends-on: T5
- Acceptance: `cd server && pnpm typecheck`; behaviour in T13 (`server/test/intent-classifier.test.ts`).
- Gotchas: never construct a provider or read `process.env`; `MockLLMProvider` validates the fixture
  against the schema (`mocks.ts:89-105`) and records `calls` - tests read the messages from there.

### T8 IntentService (compute / getOrCompute / recompute / ensureForRun)
- Action: Create `server/src/modules/intent/service.ts`: `class IntentService { constructor(container: Container, repo?: ReviewRepository) }`
  (`repo ?? container.reviewRepo`; injectable like `ConventionsService`, `conventions/service.ts:52-57`).
  - `getOrCompute(ws, prId, log?)`: pull must exist in ws (`NotFoundError`); stored -> return
    `toIntentRecord`; else `compute`.
  - `recompute(ws, prId, log?)`: always `compute`.
  - `ensureForRun(ws, pull, repoRow, diff, log?)`: `repo.getIntent(pull.id)` -> stored or compute with the
    pre-loaded diff (no `loadDiff` call). Returns `Intent`.
  - private `compute`: pipeline from Architecture; github `await this.container.github().catch(() => null)`;
    `webFetch = container.config.externalFetchEnabled ? container.webFetch : null`; model via
    `resolveFeatureModel(container, ws, 'review_intent')` (`settings/feature-models.ts:51`); token count via
    `container.tokenizer.count`; `log.info({ ...savings, refsChars }, savingsLogLine(...))`;
    `repo.upsertIntent`; in-flight de-dup map keyed by prId (deleted in `finally`).
  - LLM/config errors propagate from `getOrCompute`/`recompute` (route turns them into the error envelope);
    reference errors never do.
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert, security
- Owned paths: `server/src/modules/intent/service.ts` (new)
- Depends-on: T3, T4, T6, T7
- Acceptance: `cd server && pnpm typecheck`; behaviour in T15 (`server/test/intent-service.test.ts`).
- Gotchas: `resolveFeatureModel` reads `container.db` directly (`feature-models.ts:41-44`) - hermetic tests
  stub `db.select().from().where()` like `server/test/conventions-service.test.ts:91-94`. A PR synced by
  poll has no `pr_files` until `GET /pulls/:id` ran (server INSIGHTS 2026-12-02, `diff-loader.ts:30`) -
  the diff may be empty; R9 still requires a title-based intent, so do not short-circuit on an empty diff.

### T9 Intent routes + module registration
- Action: Create `server/src/modules/intent/routes.ts` (thin plugin, pattern
  `server/src/modules/conventions/routes.ts:23-35`): `GET /pulls/:id/intent` -> `service.getOrCompute(ws, id, req.log)`;
  `POST /pulls/:id/intent/recompute` with `config: { rateLimit: { max: 10, timeWindow: '1 minute' } }`
  (as `reviews/routes.ts:29`) -> `service.recompute(...)`. Params `IdParams` (`../_shared/schemas.js`),
  response schema `PrIntentRecord`. Register: one import + one entry `intent` in
  `server/src/modules/index.ts` (`:11`, `:36`).
- Package / Type: server / backend
- Skills: fastify-best-practices, onion-architecture, zod
- Owned paths: `server/src/modules/intent/routes.ts` (new), `server/src/modules/index.ts`
- Depends-on: T8
- Acceptance: `cd server && pnpm typecheck`; `GET /pulls/not-a-uuid/intent` -> 422 `validation_error`
  without a DB (T15 `server/test/intent-routes.test.ts`).
- Gotchas: no `container.db` / adapters in the route (onion checklist CRITICAL); GET may take seconds on
  first open (LLM call) - fine, the client shows a loading state.

### T10 Review run: compute intent once and inject into every agent
- Action: In `server/src/modules/reviews/run-executor.ts` `executeRuns`, after the diff log line (`:105`)
  and before the agent loop (`:107`): `const intent = await this.buildIntent(workspaceId, pull, repo, diff, runLog)`.
  `buildIntent` = `try { new IntentService(this.container, this.repo).ensureForRun(...) }` with an
  `IntentLog` adapter onto `runLog.info` (so the savings line lands in each run's Live Log); on any error
  `runLog.info('intent: skipped — <message>')` and return `undefined`. Pass it as a new parameter to
  `runOneAgent` (`:138-146`) and into `reviewPullRequest({ ..., ...(intent ? { intent } : {}) })` (`:197-221`).
  Update the class comment that already says "Loads the diff + intent once" (`:39-41,51-53`) only if wording changes.
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert
- Owned paths: `server/src/modules/reviews/run-executor.ts`
- Depends-on: T2, T8
- Acceptance: `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` green,
  including the unchanged `server/test/run-executor-skills.test.ts` (its fake container/repo has no intent
  support - the try/catch must absorb that); T15 asserts injection.
- Gotchas: compute ONCE per `executeRuns`, not per agent. `reviews.it.test.ts` runs with only an OpenAI mock
  - no OpenRouter key -> `ConfigError` -> must be swallowed; run outcome unchanged.

### T11 Client hooks for intent
- Action: Create `client/src/lib/hooks/intent.ts` (pattern `client/src/lib/hooks/conventions.ts`):
  `intentKeys.detail(prId) = ["intent", prId]`; `useIntent(prId)` -> `api.get<PrIntentRecord>(\`/pulls/${prId}/intent\`)`,
  `enabled: !!prId`, `retry: false`, `staleTime: Infinity`; `useRecomputeIntent(prId)` ->
  `api.post<PrIntentRecord>(\`/pulls/${prId}/intent/recompute\`)`, `onSuccess` -> `qc.setQueryData`. Add
  `export * from "./intent";` to `client/src/lib/hooks/index.ts`.
- Package / Type: client / ui
- Skills: react-best-practices, frontend-architecture, typescript-expert
- Owned paths: `client/src/lib/hooks/intent.ts` (new), `client/src/lib/hooks/index.ts`
- Depends-on: - (route paths fixed by this plan; `PrIntentRecord` type already exists)
- Acceptance: `cd client && pnpm typecheck && pnpm test`; hook test in T17.
- Gotchas: import `PrIntentRecord` as a TYPE from `@devdigest/shared`.

### T12 Intent card on the Overview tab
- Action: Create `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/IntentCard/`
  with `IntentCard.tsx` (`"use client"`), `index.ts`, `styles.ts`. Uses `useIntent`/`useRecomputeIntent`,
  `useTranslations("intent")`, `SectionLabel` with `right` slot (`client/src/vendor/ui/primitives/SectionLabel.tsx:11`)
  holding a `Button` with `loading` (`primitives/tokens.ts:33`) labelled "Recompute"; summary as a quote;
  IN SCOPE list with `Icon.Check`, OUT OF SCOPE with `Icon.X` (`client/src/vendor/ui/icons.tsx:102,104`);
  `Skeleton` while loading; inline error text + the same Recompute button on error; empty-list text.
  Create `client/messages/en/intent.json` (namespace `intent`: `title`, `inScope`, `outOfScope`,
  `recompute`, `recomputing`, `emptyList`, `error`, `computing`). Add `prId: string | null` to
  `OverviewTab` props and render `<IntentCard prId={prId} />` above the description when `prId`;
  `page.tsx:146` -> `<OverviewTab prBody={pr.body} prId={prId} />`.
- Package / Type: client / ui
- Skills: react-best-practices, frontend-architecture, next-best-practices
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/IntentCard/IntentCard.tsx` (new),
  `.../IntentCard/index.ts` (new), `.../IntentCard/styles.ts` (new),
  `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx`,
  `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`, `client/messages/en/intent.json` (new)
- Depends-on: T11
- Acceptance: `cd client && pnpm typecheck && pnpm test`; no string literal rendered outside
  `messages/en/intent.json` (frontend-architecture checklist); behaviour in T17.
- Gotchas: `fireEvent` only (no user-event, client INSIGHTS); do not edit `vendor/ui` primitives.

### T13 Server tests: helpers, references, classifier
- Action: Hermetic vitest files (no DB, no network):
  - `server/test/intent-helpers.test.ts`: headers present and no `+`/`-`/context line from the mock diff;
    fallback header rebuild; parser kinds, all `#N` matches de-duplicated + capped, cross-repo URL keeps
    owner/name, `http://` dropped; `isSafeRepoPath` rejects `../x.md`, `/etc/x.md`, `C:\x.md`,
    `docs\..\x.md`, `file://x.md`; budget truncation flags; `savingsLogLine` contains `saved`.
  - `server/test/intent-references.test.ts`: repo file via `MockGitClient({ files })`, issue via
    `MockGitHubClient`, URL via `MockWebFetchClient`; one failing ref skipped, others returned; `github: null`
    and `webFetch: null` skip without throwing; truncation logged once.
  - `server/test/intent-classifier.test.ts`: user message has paths + `@@` headers, no code lines;
    `body: null`, no refs -> call still made, intent non-empty (R9); references appear inside
    `<untrusted source="ref:...">`; blank model intent -> fallback; savings > 0 for a large diff.
- Package / Type: server / test
- Skills: typescript-expert, security
- Owned paths: the three files above (new)
- Depends-on: T3, T5, T6, T7
- Acceptance: `cd server && pnpm exec vitest run test/intent-helpers.test.ts test/intent-references.test.ts test/intent-classifier.test.ts` green.
- Gotchas: unit tests must NOT end in `.it.test.ts`; do not edit `mocks.ts` (owned by T3) - subclass mocks
  locally when a throwing variant is needed.

### T14 Server tests: guarded web fetch
- Action: `server/test/public-fetch.test.ts` (port the reference cases: `isBlockedAddress` table, refusals
  for `http://`, credentials, `localhost`, `127.0.0.1`, `[::1]`, `[::ffff:127.0.0.1]`, `169.254.169.254`
  before any connection) and `server/test/web-fetch.test.ts` (`GuardedWebFetchClient`: non-https and
  private host -> `ValidationError`; with `fetchPublicUrl` stubbed via `vi.mock('../src/adapters/http/public-fetch.js', …)`:
  non-`text/*` rejected, >100 KB rejected, non-2xx rejected, text returned).
- Package / Type: server / test
- Skills: security, typescript-expert
- Owned paths: `server/test/public-fetch.test.ts` (new), `server/test/web-fetch.test.ts` (new)
- Depends-on: T3
- Acceptance: `cd server && pnpm exec vitest run test/public-fetch.test.ts test/web-fetch.test.ts` green, no network.
- Gotchas: refusal cases must fail before DNS/connect so they are offline-safe; `config.ts` reads
  `dotenv/config` - not relevant here, do not load config.

### T15 Server tests: service, routes, run injection, default model
- Action:
  - `server/test/intent-service.test.ts`: fake repo (`getPull/getRepo/getIntent/upsertIntent/getPrFiles`),
    fake db as `conventions-service.test.ts:91-94`, container fake with `llm`, `git`, `github`,
    `webFetch`, `tokenizer`, `config.externalFetchEnabled`: stored intent -> no LLM call; `recompute` calls
    LLM + `upsertIntent` even when stored; unknown PR -> `NotFoundError`; `github()` rejecting -> intent
    still computed; `docs/plans/x.md` in body -> readFile called and content in the LLM message;
    `externalFetchEnabled: false` -> `webFetch` never called; savings logged once with `saved`;
    `ensureForRun` with a diff -> `getPrFiles`/`git.diff` not called; two concurrent `getOrCompute` -> one LLM call.
  - `server/test/intent-routes.test.ts`: `buildApp({ config })` + `inject` - `GET /pulls/not-a-uuid/intent`
    and `POST /pulls/not-a-uuid/intent/recompute` -> 422 (pattern `routes-smoke.test.ts:56-66`).
  - `server/test/run-executor-intent.test.ts`: pattern of `run-executor-skills.test.ts` (mock
    `reviewPullRequest`), two agents -> intent computed once, both captured inputs carry the same `intent`;
    intent compute throwing -> runs complete, inputs have no `intent`.
  - `server/test/feature-models-default.test.ts`: `defaultFeatureModel('review_intent')` is openrouter/
    deepseek-v4-flash; `resolveFeatureModel` with a stubbed override row returns the override.
- Package / Type: server / test
- Skills: typescript-expert, onion-architecture
- Owned paths: the four files above (new)
- Depends-on: T4, T8, T9, T10
- Acceptance: `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` green
  except the 8 known Windows legacy failures (server INSIGHTS 2026-12-02).
- Gotchas: `IntentService` imports `loadDiff`; stub via `vi.mock('../src/modules/reviews/diff-loader.js')`
  only where needed.

### T16 reviewer-core test: intent slot
- Action: `reviewer-core/test/prompt-intent.test.ts`: with `intent` -> `## Intent` before
  `## Diff to review`, rule text outside the untrusted block, data inside `<untrusted source="intent">`,
  each in/out-of-scope item rendered; with no intent or blank `intent` -> `user` byte-identical to the
  same parts without it; `</untrusted>` inside intent text is escaped; `reviewPullRequest` with a stub LLM
  passes intent into the assembled user prompt (pattern `reviewer-core/test/run.test.ts`).
- Package / Type: reviewer-core / test
- Skills: typescript-expert
- Owned paths: `reviewer-core/test/prompt-intent.test.ts` (new)
- Depends-on: T2
- Acceptance: `cd reviewer-core && npm run typecheck && npm test` green.

### T17 Client tests: hook + card
- Action: `client/src/lib/hooks/intent.test.tsx` (pattern `client/src/lib/hooks/conventions.test.tsx`):
  query key, GET path, recompute writes the cache. `.../IntentCard/IntentCard.test.tsx` with
  `NextIntlClientProvider messages={{ intent }}` (pattern `FindingCard.test.tsx:31`) and mocked hooks:
  summary, every in/out item, Recompute calls `mutate`, pending -> button disabled/loading, loading
  skeleton, error text.
- Package / Type: client / test
- Skills: react-testing-library, typescript-expert
- Owned paths: `client/src/lib/hooks/intent.test.tsx` (new),
  `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/IntentCard/IntentCard.test.tsx` (new)
- Depends-on: T11, T12
- Acceptance: `cd client && pnpm typecheck && pnpm test` green.

### T18 Final gate (no code)
- Action: run all checks; compare server unit failures with `main` before chasing them.
- Package / Type: all / test
- Skills: -
- Owned paths: - (read-only)
- Depends-on: T13, T14, T15, T16, T17
- Acceptance: `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` ;
  `cd client && pnpm typecheck && pnpm test` ; `cd reviewer-core && npm run typecheck && npm test` ;
  `cd e2e && npm run typecheck` ; optional with Docker:
  `cd server && pnpm exec vitest run .it.test --no-file-parallelism` (reviews.it must stay green with intent
  skipped for lack of an OpenRouter key); `git status --short` shows no change under existing
  `vendor/shared` files, `server/src/db/migrations/`, lock files.

## Parallel groups
[T1, T2, T5, T11] -> [T3, T4, T6, T7, T12, T16] -> [T8, T13, T14, T17] -> [T9, T10] -> [T15] -> [T18]

Owned paths per group are disjoint (checked): G1 vendor new files / reviewer-core src / intent constants+helpers
/ client hooks; G2 adapters+container+config+mocks / settings+client feature-models / references.ts /
classifier.ts / Overview UI + messages / reviewer-core test; G3 service.ts / 3 server test files /
2 web-fetch tests / 2 client tests; G4 routes.ts+modules/index.ts / run-executor.ts.

## Testing strategy
- **reviewer-core**: new `test/prompt-intent.test.ts`; existing `test/prompt.test.ts` proves no change when
  intent is absent. `cd reviewer-core && npm run typecheck && npm test`.
- **server unit (hermetic)**: 9 new files (T13-T15) using `src/adapters/mocks.ts` + in-memory fakes; no
  `.it.test.ts`. `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`.
  Known: 8 legacy Windows failures in `git-adapter-safety` / `indexer-pipeline` exist on main too.
- **server integration**: no new file; run the existing suite to prove runs survive a missing OpenRouter
  key (`--no-file-parallelism` on Windows, server INSIGHTS).
- **client**: hook test + card test (T17). `cd client && pnpm typecheck && pnpm test`.
- **e2e**: `cd e2e && npm run typecheck` (no flow added; the card needs an LLM, e2e runs without one).
- Manual smoke (after the gate, with keys): open a PR Overview -> card loads; API log shows the
  `saved` line; Recompute shows the loading state; a review run's Live Log shows the intent line and the
  run trace `prompt_assembly.user` contains `## Intent`.

## Risks & mitigations
- **Vendor registry drift (D1)**: `FEATURE_MODELS[review_intent]` in both vendor `platform.ts` copies still
  says `openai/gpt-4.1` while the effective default is DeepSeek. Mitigation: the override is centralised in
  `settings/feature-models.ts` and the client mirror, both reading `REVIEW_INTENT_DEFAULT_MODEL`; T15 tests
  the effective default. Anyone reading `FEATURE_MODELS` directly for `review_intent` gets the stale value -
  today only `settings/feature-models.ts:21` reads it (grep verified).
- **No OpenRouter key**: GET intent returns the `ConfigError` envelope; the card shows the error with a
  Recompute button; review runs skip intent (logged). Not a crash.
- **SSRF via PR body URLs**: connect-time address checks + redirect re-validation + HTTPS-only + caps; kill
  switch `INTENT_EXTERNAL_FETCH_ENABLED=false`. Opening a PR page triggers these fetches on first load
  (D3).
- **Prompt injection via body/issues/files/pages**: everything is wrapped untrusted in the classifier input,
  the output is schema-constrained, and the review agent gets it wrapped again; the scope rule is trusted
  text outside the block.
- **Scope rule vs injection guard**: an attacker-written intent could try to descope real defects; the
  ONE-signal-finding rule plus the existing guard (`prompt.ts:21-28`) keep at least one finding.
- **Stale intent after new commits**: `pr_intent` has no head SHA (`schema/reviews.ts:48-55`); intent is
  recomputed only when missing or on Recompute (D2). A SHA column would need a migration - out of scope.
- **Empty diff for freshly polled PRs** (server INSIGHTS, `diff-loader.ts:30`): intent falls back to title;
  acceptable per R9.
- **Out of scope, noted only**: reference branch's other security backports (e.g. skill URL import) are not
  part of this feature; `server/README.md` API map does not list per-module routes, so no docs task -
  a doc-writer pass can follow.

## Decisions needing confirmation
- **D1 Default model without editing vendor `platform.ts`** (default chosen): new
  `contracts/intent-layer.ts` + override in `settings/feature-models.ts` and `client/src/lib/feature-models.ts`.
  Alternative: one-line in-place edit of both vendor `platform.ts` copies (simpler, single source, but breaks
  the AGENTS.md rule). Confirm the override approach is acceptable to the mentor checklist.
- **D2 "Missing" only**: runs compute intent only when none is stored; no automatic recompute on head-SHA
  change (would need a migration).
- **D3 Lazy GET fetches all reference kinds** (repo files, GitHub, external pages) on first Overview open,
  then caches. Alternative: GET resolves repo files only; network refs only on Recompute / review run.
- **D4 External fetch flag default ON** (`INTENT_EXTERNAL_FETCH_ENABLED` unset = enabled), as the brief says
  "a flag to disable". Alternative: default OFF (opt-in).
- **D5 Port, not extract**: our branch has no skill URL importer, so the guarded fetcher is ported from the
  reference branch (with its connect-time DNS check) as a new adapter; nothing in `skills/` changes.
- **D6 Caps**: 5 GitHub refs, 3 URLs, 5 repo files, 12 000-char total reference budget, doc extensions
  `.md/.mdx/.txt` anywhere in the repo (not limited to `docs/`, `specs/`, `plans/`).

## Red-flags check
- DAG ok: every `Depends-on` points to an earlier group (T1/T2/T5/T11 have none; T18 last).
- Owned paths disjoint within each parallel group (listed under Parallel groups); `mocks.ts`,
  `container.ts`, `config.ts` only in T3; `modules/index.ts` only in T9; `run-executor.ts` only in T10;
  `OverviewTab.tsx`/`page.tsx` only in T12.
- Every R mapped: R1 -> T5, T7, T8, T13 | R2 -> T5, T8, T13, T15 | R3 -> T8, T15 | R4 -> T9, T11, T12, T15, T17 |
  R5 -> T2, T10, T15, T16 | R6 -> T12, T17 | R7 -> T1, T4, T15 | R8 -> T13-T18 | R9 -> T5, T7, T8, T13 |
  R10 -> T1, T3, T5, T6, T8, T13, T14, T15.
- Do-not-touch respected: no edit to existing `vendor/shared` files (new files only, both copies), no
  migration (existing `pr_intent`), no lock-file change (node built-ins only), no `.env`, no `server/clones/`.
- Every acceptance has a command or a named test.
