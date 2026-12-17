# Export to CI - Implementation Plan
Spec: specs/2026-12-17-export-to-ci/spec.md (status approved 2026-12-17; open items use their stated default, ingest channel DECIDED = pull)
Worktree: `../devdigest-ci`, branch `feat/export-to-ci` (includes `agent-runner/` from `hw/l07-agent-runner`, PR #18). Feature A (`specs/2026-12-17-multi-agent-review/`) merges first; T16 rebases B on it.

## Recommendations
Advice only, not new requirements.
- **New contract file, do not touch `eval-ci.ts`.** The client copy of `eval-ci.ts` has NO `AgentManifest` and is on the sync test's allowed-drift list (`server/test/vendor-shared-sync.test.ts:17-25`). Put every B shape in a NEW file `contracts/ci-export.ts` (identical in both copies) that `.extend()`s the existing schemas. This keeps old fields' meaning and avoids re-syncing the starter drift.
- **Pull ingest needs a small new port.** `GitHubClient` (`server/src/vendor/shared/adapters.ts:171`) has no Actions API. Add `GitHubActionsClient` as an interface in the new contract file (same pattern as `WebFetchClient` in `contracts/web-fetch.ts`, wired at `server/src/platform/container.ts:10,58`), one octokit adapter and one mock. Feature A does not own these files.
- **`manifest_version` = sha256 of the manifest YAML bytes (first 12 hex chars).** The studio stores it as `manifest_hash` on the installation; the runner computes the same hash from the file it reads. One value serves AC-40, AC-43 and the "Out of date" check (AC-53).
- **Run the runner from the base commit.** Check out `github.event.pull_request.base.sha` with `persist-credentials: false`, so a PR cannot change the runner or manifest that receives `OPENROUTER_API_KEY`. The runner gets the diff through the API anyway (`agent-runner/src/run.ts`, `fetchPrDiff`). Side effect: the install PR itself has no runner on base, so guard the run step with `hashFiles('.devdigest/runner/index.js') != ''` (skip, not red).
- **Zip without touching `api.ts`.** Return the zip as `zip_base64` inside the JSON export response; the wizard decodes it into a Blob. This keeps `client/src/lib/api.ts` (a shared file) unchanged.
- **Use the `yaml` package on the server** (same lib as the runner, `agent-runner/package.json` `yaml ^2.6.1`) so the round-trip test parses exactly like the runner. Add it with `pnpm add`, never by editing the lock file.

## Overview
Feature B lets a user export an agent into a target repo as a PR on branch `devdigest/ci` (or a zip): manifest, skills, empty memory file, a hardened GitHub Actions workflow and the bundled `agent-runner`. The workflow runs the runner on `pull_request`, posts the result, fails the check per `ci_fail_on`, and uploads `devdigest-result.json` as an artifact. The studio pulls that artifact through the GitHub API on "Refresh", verifies run id, repository id and commit SHA, and stores `agent_runs(source='ci')` + `ci_runs`. The client adds the Export Wizard, a CI tab on the agent editor and a CI Runs page.

## Requirements
AC-1 .. AC-62 of the spec, by id (including AC-28a, AC-28b). Text is not copied; see `spec.md` "Acceptance criteria (EARS)". Non-functional NF-1..NF-8 and edge cases EC-1..EC-17 are traced in the task `Covers`/`Acceptance` lines.

## Affected modules & contracts
| Package | Files |
|---|---|
| shared (both copies) | NEW `server/src/vendor/shared/contracts/ci-export.ts` + identical `client/src/vendor/shared/contracts/ci-export.ts` |
| server | `src/db/schema/ci.ts`; NEW generated migration `src/db/migrations/0017_*.sql` + `meta/0017_snapshot.json` + `meta/_journal.json` (via `pnpm db:generate`); NEW module `src/modules/ci/*`; `src/modules/index.ts` (shared, 1 import + 1 entry); NEW `src/adapters/github/actions.ts`; `src/platform/container.ts` (additive getter); `src/adapters/mocks.ts` (additive mock); `package.json` + `pnpm-lock.yaml` (via `pnpm add yaml`); NEW tests `test/ci-*.test.ts`, `test/ci-*.it.test.ts` |
| agent-runner | `src/artifact.ts`, `src/context.ts`, `src/run.ts`, `src/index.ts`, `src/run.test.ts`, NEW `src/artifact.test.ts`, NEW `src/context.test.ts` |
| client | NEW `src/lib/hooks/ci.ts` (+ test); `src/lib/hooks/index.ts` (shared, 1 line); `messages/en/ci.json`; `src/vendor/ui/nav.ts` (shared, 1 item); agent editor `AgentEditor.tsx`, `constants.ts`, `helpers.ts`, NEW `_components/CiTab/**`; NEW `src/components/ci-runs-table/`; NEW route `src/app/ci-runs/**` |
| docs | NEW `specs/2026-12-17-export-to-ci/demo.md` |

Not touched (A-owned or out of scope): `server/src/db/schema/runs.ts` (read/import only), `server/src/modules/reviews/**`, any `multi-agent` module, PR page components, `reviewer-core/`, `eval-ci.ts`, `knowledge.ts`, `adapters.ts`, `client/src/lib/api.ts`, existing migrations, `client/messages/en/shell.json` (`nav.ci-runs` already exists, line 28).

### New contract `contracts/ci-export.ts` (signatures only)
```ts
import { CiInstallation, CiRun, CiResultArtifact, CiExportInput, CiFile, AgentManifest } from './eval-ci.js'; // server copy has AgentManifest
```
Problem: the client `eval-ci.ts` has no `AgentManifest`, and the two files must be identical. So the new file imports only what BOTH copies export (`CiInstallation`, `CiRun`, `CiResultArtifact`, `CiExportInput`, `CiFile`, `CiTarget` from `./eval-ci.js`; `CiFailOn` from `./knowledge.js`). `AgentManifest` stays imported from `eval-ci.js` by server code only.
- `CiTrigger = z.enum(['opened','synchronize','reopened'])`; `CiPostAs = z.enum(['github_review','pr_comment','none'])`.
- `CiExportRequest = CiExportInput.extend({ triggers: z.array(CiTrigger).min(1).default(['opened','synchronize']), post_as: CiPostAs.default('github_review'), workflow_text: z.string().max(65_536).nullish() })` (AC-7, AC-9, AC-10).
- `CiExportPreview = { files: CiFile[], workflow_path, check_name, manifest_hash, runner_bytes: number }`.
- `CiInstallationDetail = CiInstallation.extend({ workflow_version: int, post_as, triggers, base, branch, pr_url: string|null, manifest_hash, workflow_path, check_name, repository_id: number|null, updated_at, out_of_date: boolean })` (AC-25, AC-51, AC-53).
- `CiExportResult = { installation: CiInstallationDetail, files: CiFile[], pr_url: string|null, zip_base64: string|null }` (AC-13, AC-15).
- `CiResultArtifactV2 = CiResultArtifact.extend({ repository_id, repository, commit_sha, run_id, run_attempt, run_url, manifest_version, verdict, runner_version, model }` all `.optional()`) - what the runner writes (AC-40).
- `CiResultArtifactStrict = CiResultArtifactV2.required({ repository_id, repository, commit_sha, run_id, run_attempt, run_url, manifest_version })` - what the ingest accepts (AC-38, AC-40).
- `CiRunDetail = CiRun.extend({ repo, commit_sha, verdict: string|null, agent_run_id: string|null, agent_id: string|null, manifest_version: string|null, model: string|null, pr_id: string|null, run_attempt: number|null })` (AC-46, AC-48).
- `CiRunsQuery = { repo?: string, agent_id?: uuid, offset: int>=0 default 0, limit: int 1..50 default 50 }`; `CiRunsPage = { items: CiRunDetail[], next_offset: number|null }` (AC-50, NF-4).
- `CiRefreshResult = { ingested: number, duplicates: number, rejected: { run_id: number, code: 413|422, reason: string }[] }` (AC-37..AC-42).
- Port: `interface GitHubActionsClient { getRepository(repo: RepoRef): Promise<{ id: number; fullName: string }>; listWorkflowRuns(repo: RepoRef, workflowFile: string, perPage: number): Promise<ActionsRun[]>; listRunArtifacts(repo: RepoRef, runId: number): Promise<ActionsArtifact[]>; downloadArtifactZip(repo: RepoRef, artifactId: number, maxBytes: number): Promise<Uint8Array>; listPullCommitShas(repo: RepoRef, prNumber: number): Promise<string[]> }` with plain TS `ActionsRun = { id, runAttempt, headSha, repositoryId, htmlUrl, event, status, conclusion, pullRequestNumbers: number[], createdAt }`, `ActionsArtifact = { id, name, sizeInBytes, expired }`. `RepoRef` is re-declared locally as a type (the file must not import `adapters.ts`, which differs between copies).

## Architecture
Onion layers in `server/src/modules/ci/`:
- Domain (pure, no I/O): `constants.ts`, `manifest.ts` (agent -> `AgentManifest` -> YAML, hash), `workflow.ts` (Configure options -> workflow text), `bundle.ts` (files -> zip bytes, fflate `zipSync`), `helpers.ts` (row -> DTO, workflow version bump, out-of-date), `ingest-helpers.ts` (artifact parse + verification rules, run status mapping, trace doc).
- Application: `export-service.ts` (preview / export / installations), `ingest-service.ts` (refresh, one transaction per run).
- Infrastructure: `installations-repository.ts`, `runs-repository.ts` (Drizzle, workspace-scoped), `runner-bundle.ts` (reads `agent-runner/dist/index.js`, injectable), `src/adapters/github/actions.ts` (octokit).
- Delivery: `routes.ts` (Zod from `ci-export.ts`, `getContext`, one service call).

```mermaid
sequenceDiagram
  participant C as Client (CI Runs / CI tab)
  participant R as ci/routes.ts
  participant I as IngestService
  participant A as GitHubActionsClient
  participant G as GitHubClient
  participant D as runs-repository (Postgres)
  C->>R: POST /ci/runs/refresh
  R->>I: refresh(workspaceId)
  I->>D: list gha installations of workspace
  loop each installation
    I->>A: getRepository, listWorkflowRuns(workflow_path)
    loop each completed run not yet stored (run id + attempt)
      I->>A: listRunArtifacts, downloadArtifactZip (<= 256 KB)
      I->>I: unzip, CiResultArtifactStrict.safeParse, verify ids
      I->>A: listPullCommitShas(pr)
      I->>D: tx: insert agent_runs(source=ci) + run_traces + ci_runs
    end
  end
  I-->>R: CiRefreshResult
```

### HTTP routes (all `getContext`-scoped; 404 `NotFoundError`, 422 `ValidationError`)
| Method + path | Body / query | Returns |
|---|---|---|
| `POST /agents/:id/ci/preview` | `CiExportRequest` | `CiExportPreview` (no GitHub call, NF-1) |
| `POST /agents/:id/ci/export` | `CiExportRequest` (`action: open_pr \| files`) | `CiExportResult` |
| `GET /agents/:id/ci/installations` | - | `CiInstallationDetail[]` |
| `GET /ci/runs` | `CiRunsQuery` | `CiRunsPage` |
| `GET /ci/runs/:id` | - | `CiRunDetail` |
| `POST /ci/runs/refresh` | none (`.nullish()` body, server INSIGHTS 2026-12-09) | `CiRefreshResult` |

### Generated workflow (shape, not code) - `.github/workflows/devdigest-<slug>.yml`
`name` -> `on: pull_request: types: [<Configure>]` -> `permissions: { contents: read, pull-requests: write }` (only `contents: read` when post mode `none`) -> `concurrency: { group: devdigest-<slug>-${{ github.event.pull_request.number }}, cancel-in-progress: true }` -> job `devdigest-review-<slug>` (= check name, AC-28b) with `if: github.event.pull_request.head.repo.full_name == github.repository`, `runs-on: ubuntu-latest`, `timeout-minutes: 10` -> steps: checkout (SHA-pinned, `ref: base.sha`, `persist-credentials: false`), setup-node (SHA-pinned, node 20), run `node .devdigest/runner/index.js` with `env:` `OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}`, `GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}`, `PR_NUMBER`, `PR_HEAD_SHA`, `DEVDIGEST_RUN_URL`, `DEVDIGEST_POST_AS` -> upload-artifact (SHA-pinned, `if: ${{ !cancelled() }}`, name `devdigest-result`, `if-no-files-found: ignore`, `retention-days: 7`). A comment line marks `# placeholder: uses: devdigest/review-action@v1 (not published)`.

## Tasks

### T1 Shared contract `ci-export.ts` (both copies)
- Action: Create the new contract file with the shapes and the `GitHubActionsClient` port listed above; identical text in both copies. Import from `./eval-ci.js` and `./knowledge.js` only names that exist in BOTH copies. Do not add it to the `index.ts` barrel (import by path, A spec rule 2). Add a contract test.
- Package / Type: server + client / core
- Skills: zod, typescript-expert
- Owned paths: `server/src/vendor/shared/contracts/ci-export.ts` (new), `client/src/vendor/shared/contracts/ci-export.ts` (new), `server/test/ci-export-contract.test.ts` (new)
- Covers: AC-9, AC-10, AC-23, AC-38, AC-40, AC-56
- Depends-on: -
- Acceptance: test `ci-export-contract.test.ts` checks: `CiExportRequest` default triggers = `['opened','synchronize']`, empty triggers -> parse error, `CiResultArtifactStrict` rejects an artifact without `commit_sha`, old runner artifact (no new fields) still passes `CiResultArtifact`; sync test passes - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/ci-export-contract.test.ts test/vendor-shared-sync.test.ts` and `cd client && pnpm typecheck`
- Gotchas: implementer guard blocks Bash commands that mention the vendor/shared path; use Write/Edit only (server INSIGHTS 2026-12-10). First VALUE import of a contract in the client needs `extensionAlias` - already in `client/next.config.mjs` (client INSIGHTS 2026-12-02); still open the page in a browser once.

### T2 DB schema + new migration
- Action: Additive columns in `server/src/db/schema/ci.ts`. `ci_installations` + `workspace_id` (uuid FK workspaces, cascade, nullable for old rows), `post_as`, `triggers` (jsonb), `base`, `branch` (default `devdigest/ci`), `pr_url`, `workflow_path`, `check_name`, `workflow_version` (int not null default 1), `workflow_hash`, `manifest_hash`, `repository_id` (bigint, mode number), `updated_at`; unique index `(agent_id, repo, target_type)`. `ci_runs` + `workspace_id`, `agent_id` (FK agents, set null), `agent_run_id` (FK `agent_runs.id`, set null; import `agentRuns` from `./runs` read-only), `repo`, `repository_id` (bigint), `commit_sha`, `gh_run_id` (bigint), `gh_run_attempt` (int), `verdict`, `duration_ms`, `manifest_version`, `model`; unique index `(repository_id, gh_run_id, gh_run_attempt)`; index `(workspace_id, ran_at)`. Then run `pnpm db:generate` (one new migration) and `pnpm db:migrate` on the dev DB.
- Package / Type: server / backend
- Skills: drizzle-orm-patterns
- Owned paths: `server/src/db/schema/ci.ts`, `server/src/db/migrations/0017_*.sql` (new, generated), `server/src/db/migrations/meta/0017_snapshot.json` (new, generated), `server/src/db/migrations/meta/_journal.json` (generated append only)
- Covers: AC-25, AC-41, AC-42, AC-45, AC-55
- Depends-on: -
- Acceptance: generated SQL has only `ALTER TABLE ... ADD COLUMN` / `CREATE (UNIQUE) INDEX` / `ADD CONSTRAINT` (no DROP); `git diff --stat main -- server/src/db/migrations` shows only new files plus `_journal.json` - verify with `cd server && pnpm db:generate && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`
- Gotchas: never hand-edit an existing migration (`AGENTS.md`); `ci_installations`/`ci_runs` had no workspace column (`server/src/db/schema/ci.ts:4-26`), so scoping depends on the new `workspace_id`. EC-13: `ci_runs.ci_installation_id` keeps `onDelete: 'set null'` (`ci.ts:16`). If the implementer guard blocks `pnpm db:generate` writing to `migrations/`, the main session runs it (server INSIGHTS 2026-12-09).

### T3 agent-runner: artifact fields + env wiring
- Action: `context.ts` - read `pull_request.head.sha` from the event payload, `PR_HEAD_SHA` env as override; read `GITHUB_REPOSITORY_ID`, `GITHUB_RUN_ID`, `GITHUB_RUN_ATTEMPT`, `DEVDIGEST_RUN_URL` (fallback `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`). `manifest.ts` is NOT changed; `run.ts` computes `manifest_version` = sha256 (12 hex) of the manifest file bytes it loaded (add a pure `manifestHash(bytes)` in `artifact.ts`, same algorithm as server `manifest.ts`). `artifact.ts` builds `CiResultArtifactV2` (import by path from `@devdigest/shared/contracts/ci-export.js`) with the new fields + `verdict` (from the deterministic payload event) + `model` + `runner_version`. `index.ts` unchanged except passing env (keep `DEVDIGEST_POST_AS`, AC-23). Add tests: CRITICAL fixture at `ci_fail_on=critical` -> exit 1; WARNING-only -> exit 0; artifact never contains the `OPENROUTER_API_KEY` value nor `sk-or-` prefix; artifact has all strict fields.
- Package / Type: agent-runner / core
- Skills: typescript-expert, zod
- Owned paths: `agent-runner/src/context.ts`, `agent-runner/src/artifact.ts`, `agent-runner/src/run.ts`, `agent-runner/src/index.ts`, `agent-runner/src/run.test.ts`, `agent-runner/src/artifact.test.ts` (new), `agent-runner/src/context.test.ts` (new)
- Covers: AC-26, AC-27, AC-28, AC-35, AC-40, AC-61 (unit part)
- Depends-on: T1
- Acceptance: tests `run.test.ts > ci_fail_on=critical: CRITICAL finding exits 1`, `> WARNING-only exits 0`, `artifact.test.ts > artifact passes CiResultArtifactStrict`, `> artifact has no secret value`, `context.test.ts > reads head sha, repo id, run id/attempt, run url`; existing 23 tests stay green; `dist/index.js` built - verify with `cd agent-runner && pnpm typecheck && pnpm test && pnpm build`
- Gotchas: `cd reviewer-core && pnpm install` once or typecheck fails on `zod`/`openai` (agent-runner INSIGHTS 2026-07-08 What Doesn't Work). The runner resolves `@devdigest/shared` to the SERVER copy (`agent-runner/tsconfig.json`, INSIGHTS Codebase Patterns), and `vitest.config.ts` re-declares the alias - the `contracts/ci-export.js` subpath must resolve in both. Narrow on `result.artifact === null`, not on `error` (INSIGHTS Recurring Errors). Keep the hard-fail rule: no artifact on failure (`run.ts` single try/catch, EC-11).

### T4 Server pure generators: manifest, workflow, zip
- Action: Create `modules/ci/constants.ts` (branch `devdigest/ci`, paths, `RUNNER_PATH='.devdigest/runner/index.js'`, `MEMORY_PATH`, `ACTION_PINS` = `{ checkout, setupNode, uploadArtifact }` each `{ sha: 40 hex, version }`, `ARTIFACT_NAME='devdigest-result'`, `MAX_ARTIFACT_BYTES=256*1024`, `DEFAULT_TIMEOUT_MIN=10`, `GENERATED_TARGETS=['gha']`). `manifest.ts`: `slugify(name)`, `toAgentManifest(agent, skillNames): AgentManifest` (validated with `AgentManifest.safeParse`; failure -> `ValidationError` naming the field), `manifestYaml(m): string` (`yaml` stringify), `manifestHash(yaml): string`. `workflow.ts`: `renderWorkflow({ slug, agentName, triggers, postAs, pins, timeoutMin }): string` per the shape in Architecture. `bundle.ts`: `buildFiles({ manifestYaml, skills, memory, workflowText, runnerJs }): CiFile[]` (`editable` true only for the workflow, AC-7) and `zipFiles(files): Uint8Array` (fflate `zipSync`). Run `cd server && pnpm add yaml@^2.6.1`. Resolve real pins: `gh api repos/actions/checkout/releases/latest`, then `gh api repos/actions/checkout/git/ref/tags/<tag>` (deref annotated tags via `git/tags/<sha>`), same for `actions/setup-node`, `actions/upload-artifact`; record SHA + tag in `ACTION_PINS` and in the `# vX.Y.Z` comment.
- Package / Type: server / backend (domain)
- Skills: typescript-expert, zod, security
- Owned paths: `server/src/modules/ci/constants.ts` (new), `server/src/modules/ci/manifest.ts` (new), `server/src/modules/ci/workflow.ts` (new), `server/src/modules/ci/bundle.ts` (new), `server/package.json`, `server/pnpm-lock.yaml` (via `pnpm add` only), `server/test/ci-manifest.test.ts` (new), `server/test/ci-workflow.test.ts` (new), `server/test/ci-bundle.test.ts` (new)
- Covers: AC-6, AC-7, AC-15, AC-19, AC-20, AC-21, AC-22, AC-23, AC-24, AC-26, AC-29, AC-30, AC-31, AC-32, AC-33, AC-34, AC-36, NF-6, EC-1, EC-3, EC-15
- Depends-on: T1
- Acceptance: `ci-manifest.test.ts`: YAML parses back through `AgentManifest` equal to input; empty model -> `ValidationError` naming `model`; YAML has no `sk-`, `OPENROUTER`, `/Users/`, `C:\\`; no skills -> `skills: []`. `ci-workflow.test.ts`: `permissions` exactly `contents: read` + `pull-requests: write` (and only `contents: read` for `none`); contains `pull_request:` and not `pull_request_target`; every `uses:` matches `/@[0-9a-f]{40} # v/`; no `${{ github.event.` inside any `run:` line; only `secrets.OPENROUTER_API_KEY` / `secrets.GITHUB_TOKEN` referenced; types equal Configure input; `DEVDIGEST_POST_AS` set; fork `if:` present; `timeout-minutes` <= 15; `concurrency` with `cancel-in-progress: true`; runs `node .devdigest/runner/index.js`; `review-action@v1` only inside a comment. `ci-bundle.test.ts`: file list = manifest, one md per skill, `memory.jsonl` (empty), workflow, runner; zip entries = same paths and bytes - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/ci-manifest.test.ts test/ci-workflow.test.ts test/ci-bundle.test.ts`
- Gotchas: in `ci_fail_on` the agent schema enum and `CiFailOn` match (`server/src/db/schema/agents.ts:25`); agent `strategy` default is `single-pass` (`agents.ts:20`) - all values are valid in `AgentManifest`. Memory: the `memory` table exists (`server/src/db/schema/knowledge.ts:9`) but no module reads it, so `memory.jsonl` is empty (spec default). If `gh` needs auth, ask the user to log in; never guess a SHA.

### T5 GitHub Actions adapter, container getter, mock
- Action: `src/adapters/github/actions.ts` (new) `OctokitGitHubActionsClient implements GitHubActionsClient` using `octokit.rest.repos.get`, `actions.listWorkflowRuns` (`event: 'pull_request'`, `status: 'completed'`), `actions.listWorkflowRunArtifacts`, `actions.downloadArtifact` (`archive_format: 'zip'`; reject if `size_in_bytes > maxBytes` BEFORE download), `pulls.listCommits` (paginate, cap 250); reuse `withRetry`/`withTimeout` like `octokit.ts:245-262`. `container.ts`: `ContainerOverrides.githubActions?`, lazy `async githubActions()` built from `GITHUB_TOKEN` like `github()` (`container.ts:172-179`, `ConfigError` when missing). `mocks.ts`: `MockGitHubActionsClient` with settable runs/artifacts/zips/commits and call log.
- Package / Type: server / backend (infrastructure)
- Skills: onion-architecture, typescript-expert, security
- Owned paths: `server/src/adapters/github/actions.ts` (new), `server/src/platform/container.ts`, `server/src/adapters/mocks.ts`, `server/test/ci-actions-adapter.test.ts` (new)
- Covers: AC-37, AC-39
- Depends-on: T1
- Acceptance: test with a fake octokit: artifact larger than max is not downloaded; maps run fields (`head_sha`, `repository.id`, `run_attempt`, `pull_requests[].number`); container returns override when set - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/ci-actions-adapter.test.ts test/adapters.test.ts`
- Gotchas: these three files are not in the spec's B list but A does not own them (A spec "Feature A must NOT change"/owned lists) - keep edits additive. `modules/*` must not import `src/adapters/*`; services get it only through `container.githubActions()` (onion rule). Never log the token.

### T6 Server export service (preview, export, installations)
- Action: `installations-repository.ts` (workspace-scoped: `upsertInstallation`, `listByAgent`, `getByKey`, `listGhaByWorkspace`). `runner-bundle.ts`: `readRunnerBundle(): Promise<string>` reading `agent-runner/dist/index.js` resolved from `import.meta.url` (repo root), injectable into the service; missing file -> `ConfigError('Runner bundle missing: run "pnpm build" in agent-runner')`. `helpers.ts`: `toInstallationDto(row, currentManifestHash)`, `nextWorkflowVersion(row|undefined, workflowHash)` (+1 only when hash differs, AC-25), `isOutOfDate`. `export-service.ts` `CiExportService(container, readBundle = readRunnerBundle)`: `preview(ws, agentId, input)` - agent 404, repo must be in workspace `repos` (404), `target !== 'gha'` -> `ValidationError` 422 "Not available yet" (AC-5), build manifest (T4) + skills from `container.agentsRepo.linkedSkills` (`server/src/modules/agents/repository.ts:192`), render workflow, NO GitHub call. `export(ws, agentId, input)`: same files, but the workflow is `input.workflow_text` when given (AC-7); `files` -> zip, no GitHub call (AC-15); `open_pr` -> `container.github()` `commitFiles({branch:'devdigest/ci', base})` then `findOpenPr` -> reuse or `openPullRequest` (AC-13, AC-14), and `container.githubActions().getRepository` for `repository_id`; GitHub errors -> `ExternalServiceError` with a readable message, nothing saved (AC-18); on success upsert the installation (AC-16). `installations(ws, agentId)`: DTOs with `out_of_date` (current manifest hash vs stored, AC-53).
- Package / Type: server / backend
- Skills: onion-architecture, drizzle-orm-patterns, zod, security
- Owned paths: `server/src/modules/ci/installations-repository.ts` (new), `server/src/modules/ci/runner-bundle.ts` (new), `server/src/modules/ci/helpers.ts` (new), `server/src/modules/ci/export-service.ts` (new), `server/test/ci-helpers.test.ts` (new), `server/test/ci-export-service.test.ts` (new), `server/test/ci-export.it.test.ts` (new)
- Covers: AC-2, AC-5, AC-13, AC-14, AC-15, AC-16, AC-17, AC-18, AC-19, AC-20, AC-25, AC-53, AC-55, NF-1, NF-8, EC-4, EC-5, EC-6
- Depends-on: T2, T4, T5
- Acceptance: `ci-export-service.test.ts` (mocks): preview makes 0 GitHub calls; `circle` -> 422; `open_pr` commits to `devdigest/ci` never to base (`MockGitHubClient` payload check, `mocks.ts:268`); existing open PR -> no second `openPullRequest`; `commitFiles` throws -> error, no upsert; edited workflow text is the committed text; response JSON has no secret value. `ci-export.it.test.ts` (Postgres): export twice with same workflow -> version 1; changed workflow -> version 2; other workspace -> 404; agent edit -> `out_of_date: true`. `ci-helpers.test.ts`: version bump and out-of-date rules - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/ci-helpers.test.ts test/ci-export-service.test.ts` and (Docker) `pnpm exec vitest run test/ci-export.it.test.ts`
- Gotchas: `ValidationError` is always 422 (server INSIGHTS 2026-12-08). `commitFiles` creates the branch from `base` or fast-forwards it (`server/src/adapters/github/octokit.ts:264-330`). Unique violation code is on `err.cause` (`server/src/platform/db-errors.ts:15`) - prefer `onConflictDoUpdate` on the new unique index. On Colima set `DOCKER_HOST`/`TESTCONTAINERS_*` (server INSIGHTS Recurring Errors).

### T7 Server ingest service (pull channel)
- Action: `ingest-helpers.ts` (pure): `parseArtifactZip(bytes, maxBytes)` (fflate `unzipSync` with `filter` on `devdigest-result.json`, guard `originalSize`), `validateArtifact(json)` -> `CiResultArtifactStrict` or `ValidationError` 422 (AC-38), `verifyArtifact({ artifact, run, repoIdFromGitHub, installation, prCommitShas })` -> list of reasons: `artifact.run_id === run.id`, `run_attempt` match, `repository_id === run.repositoryId === repoIdFromGitHub` (and `=== installation.repository_id` when set), `commit_sha === run.headSha` and in `prCommitShas`, `pr_number` in `run.pullRequestNumbers` when GitHub lists any (AC-39); `toCiRunStatus(artifact)` (`no_findings` when 0, else `succeeded`, EC-12); `buildCiTrace(...)` -> `RunTrace` with `config.source='ci'`, `config.version=manifest_version`, `config.model`, log lines `commit_sha=...`, `runner_version=...`, `run_url=...` (AC-43). `runs-repository.ts`: `existsRun(repositoryId, runId, attempt)`, `findPrId(ws, repoFullName, prNumber)`, `insertCiResult(tx, {...})` writing `agent_runs` (source `ci`, status `done`, `prId` or null, model, provider, duration, cost or null, findings_count, blockers), `run_traces`, `ci_runs`; `listRuns(ws, query)`, `getRun(ws, id)`. `ingest-service.ts` `CiIngestService(container)`: `refresh(ws)` per gha installation -> runs -> skip stored (`existsRun`) -> artifacts -> size check (413 reason, NF-5) -> parse/verify -> one `db.transaction` per run; unique-violation on the `ci_runs` index counts as duplicate (AC-42); returns `CiRefreshResult`. Findings attribution (AC-44): the artifact carries counts only (spec default), so no attribution read; if a future artifact has `findings`, the code path reads A's `FindingAttribution` by its contract file only and never writes it - leave a typed TODO-free branch that stores the run with the installation's agent.
- Package / Type: server / backend
- Skills: onion-architecture, drizzle-orm-patterns, zod, security
- Owned paths: `server/src/modules/ci/ingest-helpers.ts` (new), `server/src/modules/ci/runs-repository.ts` (new), `server/src/modules/ci/ingest-service.ts` (new), `server/test/ci-ingest-helpers.test.ts` (new), `server/test/ci-ingest-service.test.ts` (new), `server/test/ci-ingest.it.test.ts` (new)
- Covers: AC-37, AC-38, AC-39, AC-40, AC-41, AC-42, AC-43, AC-44, AC-45, AC-49, NF-3, NF-5, NF-8, EC-8, EC-9, EC-10, EC-12, EC-13, EC-17
- Depends-on: T1, T2, T5
- Acceptance: `ci-ingest-helpers.test.ts`: invalid JSON / missing `commit_sha` -> 422; wrong repo id -> reason; SHA not in PR commits -> reason; > 256 KB -> 413 reason; trace passes `RunTrace.parse`. `ci-ingest.it.test.ts` (Postgres + `MockGitHubActionsClient`): valid run -> 1 `agent_runs` (`source='ci'`) + 1 `ci_runs` linked to installation, repo, PR number, SHA, URL; same run twice -> still 1 + 1; unknown PR -> `ci_runs` stored, `agent_runs.pr_id` null; invalid / wrong-SHA / wrong-repo -> 0 rows; null cost stays null; agent deleted -> `ci_runs` kept with null installation; refresh with no GitHub token -> `ConfigError`, nothing stored - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/ci-ingest-helpers.test.ts test/ci-ingest-service.test.ts` and (Docker) `pnpm exec vitest run test/ci-ingest.it.test.ts`
- Gotchas: fflate allocates `originalSize` - check it before inflating (server INSIGHTS 2026-12-02, `server/src/modules/skills/helpers.ts:195`). `agent_runs` columns: `server/src/db/schema/runs.ts:8-33` (A may add a nullable column; do not edit `runs.ts`). The PR row is `pull_requests` unique on `(repo_id, number)` (`server/src/db/schema/pulls.ts:31`). The run-attempt pair is the idempotency key, not the run id alone.

### T8 Server routes + module registration
- Action: `modules/ci/routes.ts` - the six routes in Architecture with Zod schemas from `ci-export.ts` (path import), `getContext`, one service call each; `IdParams` uuid; export route `bodyLimit: 128 * 1024`; refresh body `.nullish()`. Register `ci` in `server/src/modules/index.ts` (one import + one entry).
- Package / Type: server / backend (delivery)
- Skills: fastify-best-practices, onion-architecture, zod
- Owned paths: `server/src/modules/ci/routes.ts` (new), `server/src/modules/index.ts`, `server/test/ci-routes.test.ts` (new)
- Covers: AC-5, AC-20, AC-38, AC-46, AC-50, AC-55, NF-4
- Depends-on: T6, T7
- Acceptance: `ci-routes.test.ts` (app with mocks): unknown agent -> 404; `target: 'circle'` -> 422; bad body (`triggers: []`) -> 422; `GET /ci/runs?limit=51` -> 422; `POST /ci/runs/refresh` without body -> 200; routes appear in `routes-smoke` - verify with `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`
- Gotchas: `routes.ts` must not use `container.db` / `container.github()` (onion checklist). App-wide `bodyLimit` is 1 MB (`server/src/app.ts:50`).

### T9 Client CI hooks
- Action: `client/src/lib/hooks/ci.ts`: `useCiPreview(agentId)` (mutation), `useCiExport(agentId)` (mutation, invalidates `["ci-installations", agentId]`, `["ci-runs"]`), `useCiInstallations(agentId)`, `useCiRuns(query)` (key `["ci-runs", query]`), `useCiRun(id)`, `useRefreshCiRuns()` (mutation, invalidates `["ci-runs"]` prefix). Types from `@/vendor/shared/contracts/ci-export` by path. Add `export * from "./ci";` to the barrel.
- Package / Type: client / ui
- Skills: react-best-practices, react-testing-library, typescript-expert
- Owned paths: `client/src/lib/hooks/ci.ts` (new), `client/src/lib/hooks/ci.test.tsx` (new), `client/src/lib/hooks/index.ts`
- Covers: AC-47, AC-50, AC-55
- Depends-on: T1
- Acceptance: `ci.test.tsx`: correct paths/bodies (mocked fetch), refresh invalidates runs, export invalidates installations - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/lib/hooks/ci.test.tsx`
- Gotchas: no change to `client/src/lib/api.ts` (shared); use `api.get/post` (`api.ts:65`). `pnpm test -- <path>` does not filter (client INSIGHTS 2026-12-08).

### T10 Client i18n keys (ci.json)
- Action: Add all new keys to `client/messages/en/ci.json` in one pass so later UI tasks only read it: `exportWizard.targets.notAvailable` ("Not available yet"), `exportWizard.agentSummary.*` (name, model, skills, none), `exportWizard.preview.*` (readOnly, editedBadge, securityWarning.{permissions,pullRequestTarget,unpinnedAction,eventInRun,secretLiteral}), `exportWizard.configure.*` (triggers.{opened,synchronize,reopened}, atLeastOne, overwriteTitle, overwriteBody, overwriteConfirm), `exportWizard.install.*` (openPr, downloadZip, prOpened, zipReady, retry, error), `exportWizard.nextSteps.*` (reviewPr, addSecret with `{key}`, merge, requiredCheck with `{check}`, blockNote), `ciTab.*` (installations table headers, workflowVersion, outOfDate, updateAction, addToCi, failOnLabel, runHistory, requiredCheck), `runs.*` (columns repo, pr, agent, verdict, findings, cost, duration, sha, actions; costUnknown "unknown"; error; emptyLink; detail.{title,manifestVersion,model,openPr,openActions}; filters.repo/agent; loadMore; refreshResult with counts). Keep existing keys unchanged.
- Package / Type: client / ui
- Skills: next-best-practices
- Owned paths: `client/messages/en/ci.json`
- Covers: AC-54
- Depends-on: -
- Acceptance: JSON valid, every old key still present - verify with `cd client && node -e "JSON.parse(require('fs').readFileSync('messages/en/ci.json','utf8'))" && pnpm test`
- Gotchas: tab label `agents.editor.tabs.ci` already exists (`client/messages/en/agents.json:67`); nav label `nav.ci-runs` already exists (`client/messages/en/shell.json:28`) - do not add them again.

### T11 Shared CI runs table component
- Action: `client/src/components/ci-runs-table/` (used by the CI Runs page AND the CI tab): `CiRunsTable` with columns repository, PR, agent, verdict, findings, cost, duration, short SHA (7), Actions link (`target="_blank" rel="noopener noreferrer"`), row click -> `onOpen(id)`. `helpers.ts`: `formatCost(null) -> t("runs.costUnknown")` (never `$0.00`), `shortSha`, `formatDuration`. Status shown with text, not colour only.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/components/ci-runs-table/CiRunsTable.tsx` (new), `client/src/components/ci-runs-table/CiRunsTable.test.tsx` (new), `client/src/components/ci-runs-table/helpers.ts` (new), `client/src/components/ci-runs-table/helpers.test.ts` (new), `client/src/components/ci-runs-table/index.ts` (new)
- Covers: AC-46, AC-48, AC-49, NF-7
- Depends-on: T9, T10
- Acceptance: tests: null cost renders "unknown", not `$0.00`; SHA shows 7 chars; Actions link has `target="_blank"`; all 9 columns present - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/components/ci-runs-table`
- Gotchas: reuse `@devdigest/ui` primitives (`Badge`, `SeverityBadge` with `count`, client INSIGHTS 2026-11-22); green token is `var(--ok)` (client INSIGHTS).

### T12 CI Runs page + nav entry
- Action: Route `client/src/app/ci-runs/page.tsx` (thin, renders `CiRunsView`). `_components/CiRunsView/` with filters (repo from `useRepos` `core.ts:68`, agent from `useAgents`), loading / empty (title "No CI runs yet" + link to `/agents/<first agent id>?tab=ci&wizard=1`, or `/agents` when none) / error states, "Refresh" button -> `useRefreshCiRuns` with a result line, "Load more" (offset +50), `CiRunsTable`, and `_components/CiRunDrawer/` (PR link when `pr_id`, agent, manifest version, model, Actions link in a new tab). Add one `NAV` item `{ key: "ci-runs", label: "CI Runs", icon: "Workflow", href: "/ci-runs" }` in the WORKSPACE group of `client/src/vendor/ui/nav.ts:21`.
- Package / Type: client / ui
- Skills: frontend-architecture, next-best-practices, react-best-practices, react-testing-library
- Owned paths: `client/src/app/ci-runs/page.tsx` (new), `client/src/app/ci-runs/_components/CiRunsView/**` (new), `client/src/vendor/ui/nav.ts`
- Covers: AC-46, AC-47, AC-48, AC-50, AC-54, AC-62 (UI part), NF-4, NF-7
- Depends-on: T11
- Acceptance: `CiRunsView.test.tsx`: loading skeleton, empty text + link, error state with retry, filters pass `repo`/`agent_id` to the hook, Refresh calls the mutation, drawer shows manifest version + model + PR link - verify with `cd client && pnpm typecheck && pnpm exec vitest run src/app/ci-runs`
- Gotchas: nav.ts is shared with A (A adds Multi-Agent Review) - one additive line, re-check in T16. Drawer opened from a list: render via portal (client INSIGHTS 2026-12-10). Check `isError` even with data (client INSIGHTS 2026-12-02).

### T13 Export Wizard
- Action: `.../AgentEditor/_components/CiTab/_components/ExportWizard/` (modal, portal): state in a colocated `useExportWizard` hook (step, repo, target, triggers, postAs, files, workflowText, workflowEdited, installResult); `ExportWizardSteps` from `@devdigest/ui` (`client/src/vendor/ui/ExportWizardSteps.tsx:6`) with 4 labels; Back keeps state (AC-2). Steps as children: `TargetStep` (repo select from `useRepos`, agent name/model, linked skills from `useAgentSkillLinks` `skills.ts:118`, targets: GHA selectable, CircleCI/Jenkins/Generic CLI disabled with "Not available yet"), `PreviewStep` (file list; workflow in an editable `Textarea`, others read-only; live warnings from `helpers.ts` `lintWorkflow(text): RuleId[]` - missing/extra permissions, `pull_request_target`, `uses:` without 40-hex SHA, `${{ github.event.` in a `run:` line, a literal secret pattern; warning names the rule, Continue still enabled, AC-8), `ConfigureStep` (trigger checkboxes, at least one; post mode radio; change -> `useCiPreview` regenerate; when workflow was edited ask first via `src/components/confirm-modal`, AC-11), `InstallStep` ("Open PR" / "Download zip"; zip decodes `zip_base64` to a Blob in `helpers.ts`; error keeps edits and offers retry + zip, AC-18; success shows next steps incl. secret NAME only, check name, ruleset note, AC-16, AC-17, AC-28b). Nothing is sent to export before Install is confirmed. Wizard can open at a given step (`initialStep`, used by "Update", AC-53).
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library, security
- Owned paths: `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/_components/ExportWizard/**` (new)
- Covers: AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12, AC-15, AC-16, AC-17, AC-18, AC-28b, AC-54, NF-7, EC-16
- Depends-on: T9, T10
- Acceptance: `ExportWizard.test.tsx`: 4 step labels; Back keeps repo and edited workflow; disabled targets with "Not available yet"; unticking the last trigger is blocked; Configure change after an edit opens the confirm; `pull_request_target` edit shows a warning and Continue stays enabled; export mutation not called before Install; Open PR error keeps text and shows retry + zip; success shows `OPENROUTER_API_KEY` name and no input for its value. `helpers.test.ts`: each lint rule positive/negative - verify with `cd client && pnpm typecheck && pnpm exec vitest run "src/app/agents/[id]/_components/AgentEditor/_components/CiTab/_components/ExportWizard"`
- Gotchas: `user-event` is not installed - use `fireEvent` (client INSIGHTS 2026-11-22). Kit `Modal` × is hard-coded "Close" and ignores Esc; `Toggle` has no aria-label - wrap in `<label>` (client INSIGHTS 2026-12-02). Do not fork `ExportWizardSteps`; step state must also be shown as text (NF-7).

### T14 Agent editor CI tab
- Action: Add `{ key: "ci", labelKey: "editor.tabs.ci", icon: "Workflow" }` to `TABS` (`.../AgentEditor/constants.ts:11`) and the `EditorTab` key union; `resolveEditorTab` accepts `ci` (`helpers.ts:4`); `AgentEditor.tsx:25` renders `<CiTab key={agent.id} agent={agent} />` for `tab === "ci"`. `CiTab/` (`CiTab.tsx`, `index.ts`, `_components/InstallationsList/`, `_components/FailOnSelect/`): installations (repo, target, installed date, workflow version, PR link, "Out of date" + "Update" -> wizard at Preview), empty state with "Add to CI" (AC-52), "Fail CI on" select over `CiFailOn` values saved with `useUpdateAgent` (`client/src/lib/hooks/agents.ts:61`, AC-28a), required check name + ruleset note (AC-28b), run history via `CiRunsTable` + `useCiRuns({ agent_id })`. "Add to CI" opens the wizard; `?wizard=1` in the URL opens it on load (link from T12).
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx`, `.../AgentEditor/constants.ts`, `.../AgentEditor/helpers.ts`, `.../AgentEditor/helpers.test.ts`, `.../AgentEditor/AgentEditor.test.tsx`, `.../AgentEditor/_components/CiTab/CiTab.tsx` (new), `.../CiTab/CiTab.test.tsx` (new), `.../CiTab/index.ts` (new), `.../CiTab/_components/InstallationsList/**` (new), `.../CiTab/_components/FailOnSelect/**` (new)
- Covers: AC-1, AC-28a, AC-28b, AC-51, AC-52, AC-53, AC-54, NF-7
- Depends-on: T11, T13
- Acceptance: `CiTab.test.tsx`: `?tab=ci` renders the tab; empty state with "Add to CI"; installation row shows version + PR link; `out_of_date` shows "Out of date" + "Update" that opens the wizard on Preview; Fail CI select lists 4 values and calls update with `ci_fail_on`; `helpers.test.ts`: `resolveEditorTab("ci") === "ci"` - verify with `cd client && pnpm typecheck && pnpm test`
- Gotchas: `ConfigTab` already shows a CI gate select (`.../ConfigTab/ConfigTab.tsx`, keys `agents.json:91-93`); reuse its option labels, do not remove it. `AgentEditor.test.tsx` and `AgentCard.test.tsx` already reference `ci_fail_on`.

### T15 End-to-end run on a demo repo + demo notes
- Action: Manual lab flow (same repo, not a fork): build runner, export the agent via "Open PR", review the PR (main untouched), add `OPENROUTER_API_KEY` in Actions Secrets, merge, mark `devdigest-review-<slug>` required in a ruleset, open a test PR with a CRITICAL issue, see the red required check + blocked merge, run a WARNING-only PR (green), press Refresh on CI Runs. Secret check: `gh run view <id> --log | grep -c "<key value>"` and the `sk-or-` prefix, and the same over the downloaded `devdigest-result.json`, both 0. Write results (PR URLs, run ids, SHAs, screenshots names, timings for NF-2/NF-3) to `demo.md`.
- Package / Type: e2e (manual) / docs
- Skills: security
- Owned paths: `specs/2026-12-17-export-to-ci/demo.md` (new)
- Covers: AC-59, AC-60, AC-61, AC-62, NF-2, NF-3, NF-8
- Depends-on: T3, T8, T12, T14
- Acceptance: `demo.md` lists the install PR URL, the red and green run URLs, the CI Runs row (repo, PR, SHA, Actions link) and the two `grep -c` results = 0 - verify with `grep -c "actions/runs/" specs/2026-12-17-export-to-ci/demo.md` (>= 2)
- Gotchas: Fork PRs skip by design (AC-34). Required check blocks merge only with a ruleset/branch protection (user action, Non-goal). Never print the key value in the notes; write only the count.

### T16 Rebase on feature A + full re-check
- Action: After A merges to `main`: `git fetch && git rebase origin/main` in `../devdigest-ci`. Resolve only expected conflicts (`nav.ts` keep both items; `server/src/modules/index.ts` keep both entries; `client/src/lib/hooks/index.ts` keep both lines). Migration: delete B's own `0017_*.sql` + `meta/0017_snapshot.json`, take A's `_journal.json`, run `pnpm db:generate` to produce B's migration with the next number, then `pnpm db:migrate`. Confirm no file in A's owned list changed (`git diff origin/main --stat`). Re-run every check below.
- Package / Type: server + client + agent-runner / test
- Skills: drizzle-orm-patterns
- Owned paths: `server/src/db/migrations/<next>_*.sql` (new, generated), `server/src/db/migrations/meta/<next>_snapshot.json` (new, generated), `server/src/db/migrations/meta/_journal.json` (generated), conflict hunks in `client/src/vendor/ui/nav.ts`, `server/src/modules/index.ts`, `client/src/lib/hooks/index.ts`
- Covers: AC-56, AC-57, AC-58
- Depends-on: T15 (and A merged)
- Acceptance: all green - verify with `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm exec vitest run .it.test`, `cd client && pnpm typecheck && pnpm test`, `cd agent-runner && pnpm typecheck && pnpm test && pnpm build`, `cd server && pnpm exec vitest run test/vendor-shared-sync.test.ts`; nav shows both Multi-Agent Review and CI Runs in the browser
- Gotchas: deleting B's own unmerged migration is not editing an existing (merged) one; never touch A's migration. If A changed `runs.ts`, re-check the `agent_runs` insert in `runs-repository.ts` still typechecks (new A column must be nullable).

## Parallel groups
`[T1, T2, T10] -> [T3, T4, T5, T9] -> [T6, T7, T11, T13] -> [T8, T12, T14] -> [T15] -> [T16]`

Single-agent order: T1, T2, T10, T4, T5, T3, T9, T6, T7, T8, T11, T13, T12, T14, T15, T16.

Owned paths inside each group are disjoint (`server/src/modules/ci/*` is split by file; `CiTab/_components/ExportWizard/**` (T13) vs other `CiTab/**` files (T14) in different groups).

## Testing strategy
- server unit (no Docker): `ci-export-contract`, `ci-manifest`, `ci-workflow`, `ci-bundle`, `ci-actions-adapter`, `ci-helpers`, `ci-export-service`, `ci-ingest-helpers`, `ci-ingest-service`, `ci-routes`; plus existing `vendor-shared-sync`, `routes-smoke`. Command: `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`.
- server integration (Docker / Colima env from server INSIGHTS): `ci-export.it.test.ts`, `ci-ingest.it.test.ts`. Command: `cd server && pnpm exec vitest run .it.test`.
- agent-runner: `run.test.ts` (gate fixtures), `artifact.test.ts`, `context.test.ts`. Command: `cd agent-runner && pnpm typecheck && pnpm test && pnpm build`.
- client: `hooks/ci.test.tsx`, `ci-runs-table/*.test.*`, `CiRunsView.test.tsx`, `ExportWizard.test.tsx` + `helpers.test.ts`, `CiTab.test.tsx`, `AgentEditor` tests. Command: `cd client && pnpm typecheck && pnpm test`.
- manual E2E: T15 on the demo repo.
- reviewer-core, e2e: not touched.

## Risks & mitigations
- Runner bundle size (~MBs of minified JS) in the PR and in `createTree`: preview sends `runner_bytes` and a placeholder line instead of the whole file; export reads the file server-side; runner already strips `.devdigest/**` from the reviewed diff (`agent-runner/src/run.ts`, step 3).
- Install PR has no runner on base -> review step skipped by the `hashFiles` guard; the first real review happens after merge. Document in the Install next steps.
- Artifact retention / GitHub API rate limits: refresh pages 20 runs per installation and skips stored ones; artifacts expire after 7 days (`expired: true` -> skipped, not an error).
- Same-repo PR authors can still edit `.github/workflows/*` in their PR (GitHub runs the PR's workflow version on `pull_request`). Out of scope; least-privilege token and base-ref checkout limit the impact. Noted for the security review.
- Action SHAs go stale: recorded with version comment; updating them is a normal workflow regeneration (version +1).
- A merge conflicts beyond the shared list: T16 stops and reports instead of editing A files.

## Traceability
| AC | Tasks | Tests / checks |
|---|---|---|
| AC-1 | T13, T14 | ExportWizard.test (4 steps), CiTab.test (Add to CI opens wizard) |
| AC-2 | T6, T13 | ExportWizard.test (Back keeps state, no export before Install); ci-export-service.test (preview 0 GitHub calls) |
| AC-3 | T13 | ExportWizard.test (repo list, agent name/model/skills) |
| AC-4 | T13 | ExportWizard.test (GHA selectable) |
| AC-5 | T6, T8, T13 | ci-export-service.test, ci-routes.test (`circle` -> 422); ExportWizard.test (disabled "Not available yet") |
| AC-6 | T4, T13 | ci-bundle.test (file list); ExportWizard.test (Preview list) |
| AC-7 | T4, T6, T13 | ci-bundle.test (`editable`); ci-export-service.test (edited text committed); ExportWizard.test |
| AC-8 | T13 | ExportWizard helpers.test (lint rules), ExportWizard.test (warning, Continue enabled) |
| AC-9 | T1, T13 | ci-export-contract.test (defaults, min 1); ExportWizard.test (last trigger blocked) |
| AC-10 | T1, T13 | ci-export-contract.test; ExportWizard.test (post mode) |
| AC-11 | T13 | ExportWizard.test (regenerate, confirm on edited) |
| AC-12 | T13 | ExportWizard.test (two actions) |
| AC-13 | T6 | ci-export-service.test (`devdigest/ci`, never base) |
| AC-14 | T6 | ci-export-service.test (reuse open PR) |
| AC-15 | T4, T6, T13 | ci-bundle.test (zip = same paths); ci-export-service.test (no GitHub call) |
| AC-16 | T6, T13 | ci-export.it.test (installation row); ExportWizard.test (next steps) |
| AC-17 | T6, T13 | ExportWizard.test (name only, no input); ci-export-service.test (no secret in response) |
| AC-18 | T6, T13 | ci-export-service.test (GitHub error, no upsert); ExportWizard.test (retry + zip, edits kept) |
| AC-19 | T4, T6 | ci-manifest.test (round-trip via `AgentManifest`) |
| AC-20 | T4, T6, T8 | ci-manifest.test (empty model names field); ci-routes.test (422) |
| AC-21 | T4 | ci-manifest.test (no secrets / paths) |
| AC-22 | T4 | ci-workflow.test (runner command, placeholder comment only) |
| AC-23 | T1, T3, T4 | ci-workflow.test (`DEVDIGEST_POST_AS`); runner tests keep `post_as` env |
| AC-24 | T4 | ci-workflow.test (types = Configure) |
| AC-25 | T2, T6 | ci-helpers.test, ci-export.it.test (version 1 -> 2) |
| AC-26 | T3, T4 | ci-workflow.test (env list); context.test (reads env) |
| AC-27 | T3 | run.test (CRITICAL -> exit 1) |
| AC-28 | T3 | run.test (CRITICAL red / WARNING green at `critical`) |
| AC-28a | T14 | CiTab.test (FailOnSelect saves `ci_fail_on`) |
| AC-28b | T13, T14 | ExportWizard.test, CiTab.test (check name + ruleset note) |
| AC-29 | T4 | ci-workflow.test (permissions exact) |
| AC-30 | T4 | ci-workflow.test (no `pull_request_target`, base-ref checkout) |
| AC-31 | T4 | ci-workflow.test (secret only via `secrets.*`) |
| AC-32 | T4 | ci-workflow.test (40-hex pins + version comment) |
| AC-33 | T4 | ci-workflow.test (no `github.event` in `run:`) |
| AC-34 | T4 | ci-workflow.test (fork `if:`) |
| AC-35 | T3 | existing run.test AC-21 (untrusted wrapping) kept green |
| AC-36 | T4 | ci-workflow.test (timeout, concurrency) |
| AC-37 | T5, T7 | ci-actions-adapter.test; ci-ingest.it.test (no token -> nothing stored; only GitHub-fetched artifacts) |
| AC-38 | T1, T7, T8 | ci-export-contract.test, ci-ingest-helpers.test (422) |
| AC-39 | T5, T7 | ci-ingest-helpers.test, ci-ingest.it.test (wrong repo / SHA -> 0 rows) |
| AC-40 | T1, T3, T7 | artifact.test (strict fields, no secret); ci-ingest-helpers.test |
| AC-41 | T2, T7 | ci-ingest.it.test (1 agent_runs + 1 ci_runs, one tx) |
| AC-42 | T2, T7 | ci-ingest.it.test (twice -> one row each) |
| AC-43 | T7 | ci-ingest-helpers.test (trace fields, `RunTrace.parse`) |
| AC-44 | T7 | ci-ingest.it.test (counts-only artifact stored with installation agent) |
| AC-45 | T2, T7 | ci-ingest.it.test (unknown PR -> `pr_id` null) |
| AC-46 | T8, T11, T12 | CiRunsTable.test (columns), CiRunsView.test, ci-routes.test |
| AC-47 | T9, T12 | CiRunsView.test (loading/empty/error/refresh); hooks ci.test |
| AC-48 | T11, T12 | CiRunsTable.test (new tab), CiRunsView.test (drawer) |
| AC-49 | T7, T11 | CiRunsTable helpers.test ("unknown"); ci-ingest.it.test (null kept) |
| AC-50 | T8, T9, T12 | ci-routes.test (query), CiRunsView.test (filters) |
| AC-51 | T14 | CiTab.test |
| AC-52 | T14 | CiTab.test (empty state) |
| AC-53 | T6, T13, T14 | ci-export.it.test (`out_of_date`); CiTab.test (Update -> Preview) |
| AC-54 | T10, T12, T13, T14 | ci.json keys; component tests use intl helper (missing key logs) |
| AC-55 | T2, T6, T8, T9 | ci-routes.test (404/422), ci-export.it.test (other workspace 404) |
| AC-56 | T1, T16 | vendor-shared-sync.test |
| AC-57 | every task, T16 | package typecheck + tests (+ runner build) |
| AC-58 | T16 | full re-run after rebase |
| AC-59 | T15 | demo.md |
| AC-60 | T15 | demo.md (red required check, blocked merge) |
| AC-61 | T3, T15 | artifact.test; demo.md grep counts = 0 |
| AC-62 | T12, T15 | demo.md (CI Runs row + Actions link) |

AC covered: 64/64 (AC-1..AC-62 plus AC-28a, AC-28b).

## Red-flags check
- DAG ok: every `Depends-on` points to an earlier task; no cycles.
- Owned paths disjoint within each parallel group: yes (shared files `nav.ts` T12, `modules/index.ts` T8, `hooks/index.ts` T9 each have one owner before T16).
- Every AC covered: yes (table above).
- Do-not-touch respected: no edit of existing migrations (generated new files only; T16 regenerates B's own unmerged files); lock file only via `pnpm add` (T4); no `.env`, no `server/clones/`; both vendor copies in one task (T1) with the sync test.
- A-owned files untouched: `runs.ts` imported only; no `reviews/`, multi-agent, PR page files; `FindingAttribution` only read.
- Every task has a runnable verification command and cites AC-IDs.
