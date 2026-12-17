# Export to CI - Spec
Status: approved (2026-12-17; open items not marked DECIDED use their stated default)          Date: 2026-12-17          Source: `docs/lab7/l07-text.md` (L07 lab Part 1 "Export to CI", "Безпека workflow", flow, Part 4, homework); caller brief 2026-12-17 (worktree B of the two-feature fan-out); `agent-runner/` (branch `hw/l07-agent-runner`, README, `insights/INSIGHTS.md`); `server/src/vendor/shared/contracts/eval-ci.ts`; `server/src/db/schema/ci.ts`, `runs.ts`. Design mockups ("DevDigest Design") are not available locally: no pixel details are specified here.

## Problem & goals
A tuned agent works only on the author's machine, so the team cannot rely on it for every PR. Export to CI moves the agent's versioned configuration into the target repository and runs the review in GitHub Actions through the bundled `agent-runner`. The studio must create the install PR safely, receive the result through a verified channel, and show every CI run next to local runs.

- G1 Export an agent as a reviewable PR on a separate branch `devdigest/ci` (or a zip), never touching `main`.
- G2 One manifest schema (`AgentManifest`) validates the exported file in the studio and in the runner.
- G3 The generated workflow is safe by construction (minimal token rights, secrets only in Actions Secrets, untrusted PR text, pinned external actions).
- G4 A CRITICAL finding can turn a required check red ("Fail CI on: CRITICAL").
- G5 Every CI run is visible in the studio (CI Runs page, agent CI tab) linked to the right repo, PR, commit SHA and Actions job, through an authenticated, validated ingest.

## Non-goals
- Multi-Agent Review, the multi-run service, the PR page / PR feed, the multi-agent results page (feature A, `specs/2026-12-17-multi-agent-review/spec.md`). Feature B never changes them.
- Changing the per-finding agent attribution contract. Feature A adds it; B only reads it.
- Publishing a real `devdigest/review-action@v1` action. It stays a placeholder (in the mockup / helper text only); the workflow runs the bundled runner.
- Setting branch protection / rulesets in GitHub (needs admin rights; the user does it, the wizard only tells them how).
- Reading or writing the value of any GitHub secret.
- CircleCI, Jenkins and Generic CLI generators (none exist in the repo today; see AC-5).
- Fork-PR review with secrets (first pass is same-repo PRs only, per the lab).
- A byte-identical result between runs (only the same configuration is guaranteed).
- Eval runs in CI for product agents (L06 `evals/` CI stays as is).

## User stories
- US-1 As an agent author I can click "Add to CI" on an agent and open the Export Wizard (Target -> Preview -> Configure -> Install), so that I move the agent into a repo.
- US-2 As an agent author I can preview and edit the generated files (manifest, skills, `.devdigest/memory.jsonl`, workflow) before anything is written, so that I review what will run.
- US-3 As an agent author I can choose pull_request events and how the result is posted (review, PR comment, exit code only), so that CI matches the team's habits.
- US-4 As an agent author I can install by opening a PR from branch `devdigest/ci`, or download a zip, so that nothing is written to `main` without review.
- US-5 As a repo maintainer I can trust the generated workflow (least privilege, secrets only in Actions Secrets, untrusted PR text, pinned actions), so that adding it is safe.
- US-6 As a maintainer I can set "Fail CI on" so that a CRITICAL finding makes the check fail and, with a required check, blocks merge.
- US-7 As an agent author I can see every CI run (repo, PR, agent, verdict, findings, cost, duration, link to the Actions job) on a CI Runs page, so that I follow CI quality in one place.
- US-8 As an agent author I can open the CI tab of an agent and see its installations, workflow version, run history and the "Fail CI on" setting, so that I manage CI per agent.
- US-9 As the student/grader I can run the end-to-end scenario on a demo repo and the package checks, so that the feature is proven.

## Acceptance criteria (EARS)

### Export Wizard
- AC-1 When the user activates "Add to CI" on an agent, the client shall open the Export Wizard with the four steps Target, Preview, Configure, Install, shown with the existing step indicator component. (US-1)
- AC-2 The wizard shall let the user go back to an earlier step without losing the choices and edits already made, and shall not write anything outside the studio before the Install step is confirmed. (US-1, US-4)
- AC-3 In the Target step the wizard shall let the user pick the target repository from the repositories known to the studio and show the agent name, model and linked skills that will be exported. (US-1)
- AC-4 In the Target step the wizard shall offer GitHub Actions as the main, selectable target. (US-1)
- AC-5 Where a generator for CircleCI, Jenkins or Generic CLI exists, the wizard shall offer that target as selectable; if no generator exists, then the wizard shall show it as disabled with the label "Not available yet" and the server shall reject it with HTTP 422. At the time of writing no such generator exists (see Inputs). (US-1)
- AC-6 In the Preview step the wizard shall list the generated files: `.devdigest/agents/<slug>.yaml`, `.devdigest/skills/<skill>.md` for each linked skill, `.devdigest/memory.jsonl`, `.github/workflows/devdigest-review.yml`, and the bundled runner file under `.devdigest/runner/`. (US-2)
- AC-7 In the Preview step the user shall be able to edit the workflow file (`editable`), and the edited text shall be the text that is committed or zipped. Manifest and skill files shall be shown read-only. (US-2)
- AC-8 If the user edits the workflow so that it breaks a security rule that the studio can check by text (AC-29..AC-33), then the wizard shall show a visible warning naming the rule and shall still allow the user to continue. (US-2, US-5)
- AC-9 In the Configure step the user shall choose the `pull_request` activity types: `opened` and `synchronize` are on by default, `reopened` is optional (off by default), and at least one type must stay selected. (US-3)
- AC-10 In the Configure step the user shall choose the post mode: `github_review` (default), `pr_comment` or `none` (exit code only). (US-3)
- AC-11 When the user changes Configure options, the Preview workflow text shall be regenerated from them; if the user had edited the workflow by hand, then the wizard shall ask before overwriting the edits. (US-2, US-3)
- AC-12 In the Install step the wizard shall offer two actions: "Open PR" and "Download zip". (US-4)
- AC-13 When the user chooses "Open PR", the server shall commit the files to the branch `devdigest/ci`, created from the chosen base branch, and open a PR from that branch to the base branch, and shall return the PR URL; it shall never commit to the base branch directly. (US-4)
- AC-14 If the branch `devdigest/ci` already exists with an open PR, then the server shall add a new commit to that branch and reuse the open PR instead of creating a second one. (US-4)
- AC-15 When the user chooses "Download zip", the server shall return one zip with the same files and paths as the PR would contain, and shall not call GitHub. (US-4)
- AC-16 When the export finishes (PR opened or zip created), the server shall save a `ci_installations` row for agent + repo + target, and the wizard shall show the next steps: review the PR, add `OPENROUTER_API_KEY` in Settings -> Secrets and variables -> Actions, merge the PR, and (optional) make the workflow check required in the repository rules. (US-4, US-6)
- AC-17 The wizard shall never ask for, read or display the value of `OPENROUTER_API_KEY` or any other GitHub secret; the Install step shall show only the secret's name and where to add it. (US-5)
- AC-18 If the GitHub call fails (no token, no rights, repo not found, rate limit), then the wizard shall show a readable error, keep the user's edits and allow a retry or the zip download. (US-4)

### Manifest and workflow generation
- AC-19 The server shall serialize the agent (name, provider, model, system prompt, linked skill slugs, strategy, `ci_fail_on`) to `.devdigest/agents/<slug>.yaml`, and shall validate the result with the same Zod schema `AgentManifest` that the runner uses before it is shown or written. (US-1, US-2)
- AC-20 If the agent does not pass `AgentManifest` validation (for example an empty model), then the server shall reject the export with HTTP 422 and a message naming the invalid field, and shall write nothing. (US-1)
- AC-21 The exported manifest shall carry no secret values, no API key and no local filesystem paths. (US-5)
- AC-22 The generated workflow shall run the bundled runner (`node .devdigest/runner/index.js`) and shall not depend on a published `devdigest/review-action`; any mention of `uses: devdigest/review-action@v1` shall appear only as a clearly marked placeholder comment. (US-5)
- AC-23 The generated workflow shall pass the post mode to the runner as the env var `DEVDIGEST_POST_AS` (decision on the runner's open question: post mode is a per-installation setting, not part of `AgentManifest`, which stays unchanged). (US-3)
- AC-24 The generated workflow shall trigger on `pull_request` with exactly the activity types chosen in Configure. (US-3)
- AC-25 The server shall compute a workflow version (a monotonically increasing integer per installation) and store it on the installation; a regenerated, different workflow text shall increase it by 1. (US-8)
- AC-26 The workflow shall provide the runner with `OPENROUTER_API_KEY` from `secrets.OPENROUTER_API_KEY`, `GITHUB_TOKEN`, the repository, the PR number, the commit SHA and the run URL through the environment. (US-5, US-7)

### CI gate ("Fail CI on")
- AC-27 When the runner finishes with at least one grounded finding at or above the manifest's `ci_fail_on` severity, the workflow job shall end with a failing status (exit code 1), so that a required check on that job turns red. (US-6)
- AC-28 When `ci_fail_on` is `critical` and the PR has a CRITICAL finding, the check shall be red; when the PR has only WARNING or SUGGESTION findings, the check shall be green. (US-6)
- AC-28a The "Fail CI on" selector on the agent CI tab shall offer the values of `CiFailOn` (`never`, `critical`, `warning`, `any`), and saving it shall update the agent, so that the next export (or manifest regeneration) carries the new value. (US-6, US-8)
- AC-28b The Install step and the CI tab shall show the exact check (job) name to mark as required and the text that merge is blocked only when that check is required in a ruleset or branch protection. (US-6)

### Workflow security
- AC-29 The generated workflow shall set `permissions` explicitly to `contents: read` and `pull-requests: write` (when post mode is `github_review` or `pr_comment`) and shall grant nothing else; when post mode is `none`, then it shall grant only `contents: read`. (US-5)
- AC-30 The generated workflow shall use the trigger `pull_request` and shall not use `pull_request_target`; the studio-generated workflow shall never check out or execute code from a PR head in a privileged context. (US-5)
- AC-31 The generated workflow shall refer to `OPENROUTER_API_KEY` only as `${{ secrets.OPENROUTER_API_KEY }}`; the key shall not appear in the manifest, the memory file, the artifact, the workflow text, step summaries, logs or the run trace. (US-5)
- AC-32 The generated workflow shall pin every external action (for example checkout, upload-artifact) by a full 40-character commit SHA, with the human-readable version in a comment, and shall not use a tag or branch ref. (US-5)
- AC-33 The generated workflow shall not interpolate PR title, PR body, branch names, comment text or any other `github.event.*` free text into a `run:` shell line; such values shall reach the runner only through the event payload file or env vars. (US-5)
- AC-34 When the PR comes from a fork (secrets unavailable), the generated workflow shall skip the review job instead of failing, and shall not try to bypass the restriction. (US-5)
- AC-35 The runner shall treat the diff, PR title, PR body and comments as untrusted data (kept by its existing wrapping and injection guard) and shall never execute any of this text. (US-5)
- AC-36 The workflow shall set a job `timeout-minutes` and a `concurrency` group per PR, so that a newer push cancels the older run. (US-5)

### Ingest
- AC-37 The studio shall receive `devdigest-result.json` only through the pull channel (the studio fetches the Actions artifact through the GitHub API and verifies it); an unauthenticated request or an artifact fetched from an unverified source shall be rejected and not stored. (US-7)
- AC-38 When a result arrives, the ingest shall validate it against the `CiResultArtifact` schema; if it is invalid, then the ingest shall reject it with HTTP 422 and store nothing. (US-7)
- AC-39 The ingest shall verify that the repository id from the request/artifact matches the repository of a known `ci_installations` row, and that the commit SHA is the head (or merge-base head) commit of the PR on GitHub; if either check fails, then it shall reject the result and store nothing. (US-7)
- AC-40 The `devdigest-result.json` shall carry the repository id, the PR number, the head commit SHA, the Actions run URL and the manifest version; the artifact shall contain no secret value. (US-5, US-7)
- AC-41 When a result passes validation, the ingest shall write one `agent_runs` row with `source='ci'` (agent, PR when known, model, duration, cost, status, findings count, blockers) and one `ci_runs` row linked to the installation, the repo, the PR number, the commit SHA and the Actions job URL, inside one transaction. (US-7)
- AC-42 The ingest shall be idempotent: the same Actions run id and attempt delivered twice shall produce one `ci_runs` row and one `agent_runs` row. (US-7)
- AC-43 The ingest shall store in the run trace of a CI run the manifest version, the model, the runner version and the commit SHA. (US-7)
- AC-44 Where findings are ingested, the ingest shall only read the per-finding agent attribution defined by feature A and shall not change that contract; if the attribution is absent in an artifact, then the ingest shall store the run with the agent from the installation and count-only data. (US-7)
- AC-45 If the PR is not known to the studio (repo not polled), then the ingest shall still store the `ci_runs` row (repo, PR number, SHA, URL) and set `agent_runs.pr_id` to empty; it shall not drop the result. (US-7)

### CI Runs page
- AC-46 The client shall provide a CI Runs page, reachable from the sidebar, listing for each run: repository, PR number, agent, verdict, findings count, cost, duration, commit SHA (short) and a link to the GitHub Actions job. (US-7)
- AC-47 The CI Runs page shall show loading, empty ("No CI runs yet", with a link to the Export Wizard) and error states, and a "Refresh" action that triggers the ingest of new results. (US-7)
- AC-48 When the user opens a CI run, the page shall link to the PR and show the agent, manifest version and model; the link to the Actions job shall open in a new tab. (US-7)
- AC-49 Where cost is unknown, the CI Runs page shall show "unknown" and not `$0.00`. (US-7)
- AC-50 The CI Runs page shall let the user filter by repository and by agent. (US-7)

### Agent CI tab
- AC-51 The agent editor shall have a "CI" tab (reachable by `?tab=ci`) showing: the installations (repository, target, installed date, workflow version, PR link), the run history for this agent, the "Fail CI on" selector (AC-28a), and an "Add to CI" action. (US-8)
- AC-52 The CI tab shall show an empty state with "Add to CI" when the agent has no installation. (US-8)
- AC-53 If the stored manifest of an installation differs from the agent's current config (model, prompt, skills, strategy or `ci_fail_on`), then the CI tab shall mark the installation "Out of date" and offer "Update" that reopens the wizard on the Preview step for a new commit on `devdigest/ci`. (US-8)

### Cross-cutting
- AC-54 All new user-visible strings shall be in the i18n message files (no hard-coded text). (US-1, US-7, US-8)
- AC-55 All new server routes shall validate input with Zod, scope data by workspace, and return the existing error classes (404 not found, 422 validation). (US-1, US-7)
- AC-56 The new shared contract fields shall be additive and identical in both vendor copies (`server/src/vendor/shared/` and `client/src/vendor/shared/`); the vendor sync test shall pass. (US-9)
- AC-57 Each touched package shall pass typecheck and unit tests (`server`, `client`, `agent-runner`; for the runner also `pnpm build`). (US-9)
- AC-58 After feature A is merged, feature B shall be rebased on the new base and shall pass AC-56 and AC-57 again; feature B shall not edit files owned by A (Cross-module section). (US-9)

### End-to-end (manual, on a demo repo in the same repository, not a fork)
- AC-59 When the exported PR is merged, `OPENROUTER_API_KEY` is set in Actions Secrets, and a test PR is opened in the same repository, the workflow shall run and the agent's result shall appear on the test PR (review, comment or exit code, per post mode). (US-9)
- AC-60 When "Fail CI on: CRITICAL" is set and the test PR contains a CRITICAL finding, the workflow check shall be red, and shall block merge when it is a required check. (US-6, US-9)
- AC-61 The logs of the Actions job and the content of `devdigest-result.json` shall contain no secret value (checked by searching for the key's value and for the pattern of the key prefix). (US-5, US-9)
- AC-62 After the run, the CI Runs page shall show the run linked to the right repository, PR and commit SHA, with a working link to the Actions job. (US-7, US-9)

## Edge cases
- EC-1 Agent has no skills -> `skills` is an empty list; no skill files are written -> AC-6, AC-19.
- EC-2 Skill body contains secrets or very large text -> skills are exported as they are; Preview shows them so the user can see them -> AC-6 (accepted: no secret scanning of user skills).
- EC-3 `.devdigest/memory.jsonl` has no content yet -> an empty file is generated -> AC-6.
- EC-4 Branch `devdigest/ci` already exists with an open PR -> AC-14.
- EC-5 `main` (base) is protected, or the user has no push rights -> AC-18.
- EC-6 Workflow file already exists in the repo with the same name -> the commit updates it on `devdigest/ci` and the PR diff shows the change; the user reviews it -> AC-13.
- EC-7 PR comes from a fork -> AC-34.
- EC-8 Result is delivered twice, or a workflow is re-run -> AC-42.
- EC-9 Result with an unknown repository id or unknown/old commit SHA -> AC-39.
- EC-10 Result arrives for a PR the studio does not know -> AC-45.
- EC-11 Runner hard failure (invalid manifest, LLM error, diff error) -> the runner writes no artifact and the job is red (existing runner rule); the studio shows no run for it -> AC-27 note; the Actions link is available from the PR (accepted: no handling in the studio; see Open questions on failed-run visibility).
- EC-12 Zero grounded findings -> valid APPROVE, run stored with `findings_count = 0`, status `no_findings` -> AC-41.
- EC-13 Agent deleted after install -> `ci_installations` are deleted by cascade; `ci_runs` keep their rows with a null installation -> AC-41 (existing schema `onDelete`).
- EC-14 Huge PR diff -> the runner's own limits apply; no studio handling -> accepted: no handling.
- EC-15 Two agents installed in the same repo -> each has its own manifest file and workflow job; they do not overwrite each other -> AC-6, AC-24 (see Open questions on workflow file layout).
- EC-16 User edits the workflow to use `pull_request_target` or an unpinned action -> AC-8.
- EC-17 Studio is not reachable from GitHub (local-first) -> pull ingest works without a public URL -> AC-37.

## Inputs & provenance
| Input | Source | When missing / stale |
|---|---|---|
| Agent config (name, model, prompt, strategy, `ci_fail_on`, skill links) | `agents` + skills tables (existing) | Agent not found -> 404; invalid -> 422 (AC-20) |
| Skill bodies | skills tables (existing) | Skill removed -> not exported; Preview shows the current list |
| Memory file content | studio agent memory, if the agent has any | None -> empty file (EC-3) |
| Target repo, base branch | `repos` table + GitHub (`GitHubClient`) | Unknown repo -> 404 |
| Workflow text | generated by the server from Configure choices; edited by the user | n/a |
| Bundled runner file | build output of `agent-runner/` (`ncc` bundle) | Missing -> export fails with a readable error (see Open questions on how it is supplied) |
| GitHub token | existing secrets provider (never printed) | Missing -> AC-18 |
| `OPENROUTER_API_KEY` for CI | GitHub Actions Secrets, set by the user in GitHub; the studio never sees it | Missing at run time -> the runner fails the job (existing runner rule) |
| `devdigest-result.json` | produced by `agent-runner` in the Actions job; ingested through the verified channel | Invalid -> AC-38; missing -> no run shown (EC-11) |
| Commit SHA, repository id, run URL | Actions env (`GITHUB_SHA`, `GITHUB_REPOSITORY_ID`, run id + `GITHUB_SERVER_URL`), and verified again against GitHub on ingest | Mismatch -> AC-39 |
| Per-finding agent attribution | produced by feature A (read only) | Absent -> AC-44 |

### What exists vs what is missing (checked in the repo on `main`, 2026-12-17)
Exists:
- Contracts in `eval-ci.ts` (both vendor copies): `CiTarget` (`gha|circle|jenkins|cli`), `CiFile`, `AgentManifest` (name, provider, model, system_prompt, skills, strategy, `ci_fail_on`), `CiExportInput` (repo, target, action `open_pr|files`, `post_as`, triggers, base), `CiInstallation` (id, agent_id, repo, target_type, installed_at), `CiExport`, `CiRunStatus`, `CiRun`, `CiResultArtifact`; `CiFailOn` in `knowledge.ts`.
- Tables `ci_installations` and `ci_runs` (`server/src/db/schema/ci.ts`); `agent_runs.source` enum `local|ci`; `run_traces`.
- `GitHubClient` port methods `commitFiles`, `openPullRequest`, `findOpenPr`.
- Client: `ExportWizardSteps` and `AutoTriggerStatus` in `client/src/vendor/ui`; `ci.json` messages file; `ciFailOn` strings and a "CI" tab label key in `agents.json`; Agent editor has tabs Config, Skills, Context, Evals.
- Runner (arrives by PR #18): manifest loading and validation, diff, grounding, deterministic gate, `devdigest-result.json`, `DEVDIGEST_POST_AS` env var.

Missing (B builds):
- The server `ci` module does not exist (no `server/src/modules/ci/`); the runner's INSIGHTS mention a `workflow.ts` that is not in the repo.
- `ci_installations` has no workflow version, post mode, triggers, base/branch, PR URL, manifest version or repository id. `ci_runs` has no repository, agent, commit SHA, repository id, Actions run id/attempt, verdict, duration or `agent_run_id`. These need additive columns and a NEW migration (never edit existing migrations).
- `CiResultArtifact` has no repository id, commit SHA, run URL, run id, manifest version or verdict; it needs additive optional fields (the runner writes them; the ingest requires them, AC-40).
- No Export Wizard, no CI Runs page, no CI tab, no nav entry, no routes, no api hooks.
- No generators for CircleCI, Jenkins, Generic CLI.
- `CiTarget` also lists `circle`, `jenkins`, `cli`: they stay in the enum (additive-only rule) but are not selectable until a generator exists (AC-5).

## Cross-module interactions
```mermaid
sequenceDiagram
  participant U as User
  participant C as Client (wizard)
  participant S as Server ci module
  participant G as GitHub
  participant R as agent-runner (Actions job)
  U->>C: Add to CI (agent, repo, options)
  C->>S: preview export (agent id, repo, target, triggers, post_as)
  S-->>C: files[] (manifest validated by AgentManifest)
  U->>C: edit workflow, Install
  C->>S: export (action open_pr | files, edited files)
  S->>G: commit to devdigest/ci + open PR
  S-->>C: pr_url + installation
  Note over G,R: user merges PR, adds OPENROUTER_API_KEY secret
  G->>R: pull_request event (permissions: contents read, pull-requests write)
  R->>G: fetch diff, post review/comment
  R-->>G: devdigest-result.json (artifact), exit code from ci_fail_on
  S->>G: verify run, repo id, commit SHA (and fetch artifact)
  S->>S: validate CiResultArtifact, write agent_runs(source=ci) + ci_runs
  C->>S: list CI runs
  S-->>C: runs with Actions job URL
```

Contract shapes (additive; exact names are for the planner):
- `CiResultArtifact` + optional: `repository_id: number`, `repository: string`, `commit_sha: string`, `run_id: number`, `run_attempt: number`, `run_url: string`, `manifest_version: string`, `verdict: string`, `runner_version: string`.
- `CiInstallation` + optional: `workflow_version: int`, `post_as`, `triggers: string[]`, `base: string`, `pr_url: string|null`, `manifest_hash: string`.
- `CiRun` + optional: `repo: string`, `commit_sha: string`, `verdict: string|null`, `agent_run_id: string|null`.
- Routes (shapes only): preview/export for an agent (`CiExportInput` -> `CiExport`, plus a zip response), list installations of an agent, list CI runs (filter repo, agent), refresh/ingest, and the ingest channel (see Open questions).

Ownership.
- Feature B owns: the new server `ci` module and its routes; a NEW DB migration and edits to `server/src/db/schema/ci.ts`; a NEW shared contract file or additive fields in `eval-ci.ts` for B's shapes; client Export Wizard, CI Runs page, CI tab of the agent editor, their hooks and `ci.json` messages; `agent-runner/` only where wiring needs it (artifact fields, env for commit SHA / repo id / run URL; no change for `post_as`, see AC-23).
- Feature B does NOT change: the multi-run service, the PR page / PR feed, the multi-agent results page, `multi_agent_runs`, the finding-attribution contract.
- Shared with A (change carefully, keep edits minimal and additive, re-check after A merges):
  - Navigation: `client/src/vendor/ui/nav.ts` (B adds one item for CI Runs; A may add its own item). Also `client/src/vendor/ui/` index only if a new export is needed (not expected).
  - `@devdigest/shared` contracts in BOTH copies (`server/src/vendor/shared/` and `client/src/vendor/shared/`), additive only, identical.
  - Server module registration (`server/src/modules/index.ts`), client hook barrel (`client/src/lib/hooks/index.ts`), client HTTP client (`client/src/lib/api.ts`) and migration numbering in `server/src/db/migrations/` (both features may add a migration: whoever merges second renumbers/regenerates, never edits an existing one).

Merge order (fixed): A merges FIRST (adds per-finding agent attribution; B only reads it). `agent-runner/` (PR #18) merges before both. After A merges, B rebases on the new base, resolves only the expected conflicts in the shared files above, and re-runs its checks (AC-58). Navigation is checked separately after A's merge.

## Non-functional
- NF-1 Export preview (agent with up to 10 skills) shall return in <= 2 s on the local server, with no GitHub call.
- NF-2 Opening the PR shall complete in <= 15 s for a typical repo (one atomic commit), excluding GitHub outages.
- NF-3 Ingest of one result (validation + verification + DB write) shall complete in <= 3 s, excluding the time to download the artifact.
- NF-4 The CI Runs page shall render the first 50 runs in <= 1 s after the data arrives, and page through older runs 50 at a time.
- NF-5 The ingest request body limit shall be 256 KB; larger bodies are rejected with HTTP 413.
- NF-6 The workflow job `timeout-minutes` shall be 15 or less (default 10).
- NF-7 Wizard and tab shall be keyboard operable; every control has an accessible name; step state is not conveyed by colour alone (WCAG 2.1 AA).
- NF-8 No secret value shall appear in any server log line, API response, manifest, artifact, trace or error message (0 occurrences in the E2E check, AC-61).

## Untrusted inputs
- PR title, body, branch names, diff, review comments: reach the model inside the runner. Guard: the runner's existing `wrapUntrusted` + injection guard; the workflow never puts them in a shell line (AC-33, AC-35).
- `devdigest-result.json` and its HTTP request: reach the studio database and UI. Guard: authenticated channel, schema validation, repo id and commit SHA verification, size limit, idempotency (AC-37..AC-42, NF-5); all text is escaped when rendered.
- User-edited workflow text: reaches GitHub. Guard: textual security warnings (AC-8) and the user's PR review.
- Agent system prompt and skill bodies: user-authored, written into the repo. Guard: shown in Preview before commit; manifest validated (AC-19).
- GitHub API responses used for verification: treated as data, validated by shape.

## Open questions
- DECIDED 2026-12-17 (Maksym): Ingest channel = (a) pull. The workflow uploads `devdigest-result.json` as an Actions artifact; the studio fetches it through the GitHub API with its own token on "Refresh" (and optional polling), and verifies run id, repo id and commit SHA before storing. No push endpoint in this feature.
- [NEEDS CLARIFICATION: Full commit SHAs to pin for the external actions the workflow uses (checkout, upload-artifact). They must be read from the actions' official releases at implementation time and checked; they must not be guessed here. (default: the planner resolves them with a GitHub API call and records them with the version in a comment)]
- [NEEDS CLARIFICATION: How the studio gets the bundled runner file (`.devdigest/runner/index.js`): a build step of `agent-runner` run before export, or a prebuilt copy kept next to the server? `dist/` is git-ignored in `agent-runner`. (default: the server reads the `ncc` build output of `agent-runner` and fails the export with a readable error if it is missing)]
- [NEEDS CLARIFICATION: Do failed runner jobs (no artifact) need to appear in CI Runs as `failed`? The runner writes nothing on hard failure (existing rule); showing them needs a workflow step that reports failure. (default: not shown; the user sees the red check on the PR; EC-11 accepted)]
- [NEEDS CLARIFICATION: Several agents in one repository: one workflow file with one job per agent, or one workflow file per agent? (default: one file per agent, `.github/workflows/devdigest-<slug>.yml`; the spec text uses `devdigest-review.yml` for the first/only agent as in the lab)]
- [NEEDS CLARIFICATION: Do ingested artifacts carry the findings list (needed to show per-finding attribution from A in the studio), or only counts as `CiResultArtifact` does today? (default: counts only in this feature; AC-44 applies only where findings are present)]
- [NEEDS CLARIFICATION: `.devdigest/memory.jsonl` content: what does the studio export today as agent memory (the `memory.json` messages file exists, but no memory source was verified for this spec)? (default: an empty file unless a memory source is found by the planner)]

## Traceability
| US | AC |
|---|---|
| US-1 | AC-1, AC-2, AC-3, AC-4, AC-5, AC-19, AC-20, AC-54, AC-55 |
| US-2 | AC-6, AC-7, AC-8, AC-11, AC-19 |
| US-3 | AC-9, AC-10, AC-11, AC-23, AC-24 |
| US-4 | AC-2, AC-12, AC-13, AC-14, AC-15, AC-16, AC-18 |
| US-5 | AC-8, AC-17, AC-21, AC-22, AC-26, AC-29..AC-36, AC-40, AC-61 |
| US-6 | AC-16, AC-27, AC-28, AC-28a, AC-28b, AC-60 |
| US-7 | AC-37..AC-50, AC-62 |
| US-8 | AC-25, AC-28a, AC-51, AC-52, AC-53 |
| US-9 | AC-56, AC-57, AC-58, AC-59..AC-62 |

| Goal | AC |
|---|---|
| G1 | AC-12..AC-16 |
| G2 | AC-19, AC-20 |
| G3 | AC-29..AC-36, AC-17, AC-31 |
| G4 | AC-27, AC-28, AC-28a, AC-28b, AC-60 |
| G5 | AC-37..AC-50, AC-51, AC-62 |

## Verification hints
- Wizard (AC-1..AC-18): client component tests (step flow, regenerate on Configure change, disabled targets, warnings); server route test with a mock `GitHubClient` for `commitFiles` / `openPullRequest` / `findOpenPr` and a zip response test; manual run against the demo repo (PR opens from `devdigest/ci`, `main` untouched).
- Manifest (AC-19..AC-21): server unit test that the generated YAML parses back through `AgentManifest`; the runner's own manifest test reads the same file.
- Workflow (AC-22..AC-36): server unit tests on the generated text (permissions block, `pull_request` only, no `pull_request_target`, 40-char SHAs, no `${{ github.event... }}` inside `run:`, secrets only via `secrets.*`); a fork-PR guard condition check.
- Gate (AC-27, AC-28, AC-60): runner unit tests with a CRITICAL fixture (exit 1) and a WARNING-only fixture (exit 0) at `ci_fail_on=critical`; manual: red check on the test PR, then the required-check block.
- Ingest (AC-37..AC-45): server integration tests (`*.it.test.ts`) with Postgres: invalid schema -> 422, wrong repo id / SHA -> rejected, duplicate delivery -> one row, unknown PR -> row without `pr_id`, trace fields present; unauthenticated request -> rejected.
- CI Runs and CI tab (AC-46..AC-53): client tests for loading / empty / error states, filters, unknown cost, out-of-date marker; manual check of the Actions link, repo, PR and SHA.
- Secrets (AC-17, AC-31, AC-61, NF-8): grep of the workflow text, artifact, trace and a real job log for the key value; the wizard code path has no read of secret values.
- Contracts (AC-56): `server/test/vendor-shared-sync.test.ts`.
- Packages (AC-57, AC-58): `cd server && pnpm typecheck && pnpm test` (plus `*.it.test.ts` for ingest); `cd client && pnpm typecheck && pnpm test`; `cd agent-runner && pnpm typecheck && pnpm test` (and `pnpm build`). Re-run all after rebasing on A.
- E2E (AC-59..AC-62): the lab flow on a demo repo in the same repository (not a fork): export, review the PR, add the secret, merge, open a test PR with a CRITICAL issue, check the red required check, then CI Runs. Record the actual run in the demo notes.
