# Project Context Folder - Implementation Plan
Spec: specs/2026-12-08-project-context/spec.md (status approved, 40 AC)
Branch: `lab/l05-sdd` · Execution mode: **multi-agent** (parallel implementers per group; every task carries its own unit tests in its Owned paths - test-writer is off).

## Recommendations
Advice only, not new requirements.
1. **Own table, not jsonb columns.** The course reference (`origin/lesson-5-lab/sdd-finish`) stores `attached_doc_paths` on `agents`/`skills`. Use a separate `project_doc_attachments` table instead: delete cascade (cascade, удаление тянет за собой связанные строки) comes from the FKs (EC-14), "used by N agents" is one query (AC-12), and the agent/skill `version` is never touched (AC-18), because `AgentsRepository.update` snapshots a version (`server/src/modules/agents/repository.ts:112`, `:148`).
2. **Shared limits in the contract.** Put `DEFAULT_PROJECT_CONTEXT_ROOTS`, `PROJECT_CONTEXT_BUDGET_TOKENS = 16000`, `PROJECT_DOC_MAX_BYTES = 512*1024` and `PROJECT_DOC_LIST_CAP = 1000` in the new contract file. Server and client then read one source (same pattern as `SKILL_IMPORT_MAX_BYTES`, `server/src/modules/skills/constants.ts:1`).
3. **No new dependency for globs.** `minimatch`/`picomatch` are only transitive in `server/node_modules` (not in `server/package.json`). Adding one would change the lock file. A small pure `globToRegExp` (`**`, `*`, `?`, `{a,b}`) in `helpers.ts` covers the default glob and simple custom roots, and it is easy to unit-test.
4. **Do NOT edit `INJECTION_GUARD`** (`reviewer-core/src/prompt.ts:16`). It is appended to every prompt, so any wording change breaks AC-32 ("identical to today's prompt"). AC-27 only needs the existing guard to be present.
5. **Run-time resolve per path, not a full walk.** At run start, check each attached path on its own (glob check, then a guarded read). Do not re-list the clone. This keeps NF-2 (<= 500 ms for 20 docs).
6. **Reference pitfalls to avoid:** the reference counts tokens as `ceil(bytes/4)` without reading files (breaks AC-22), lets the user edit documents (breaks AC-14 / non-goals), labels blocks `spec-0..n` with no path (breaks AC-26), and has no `not_in_repo` (breaks AC-21).

## Overview
Reviewers can attach Markdown documents from the reviewed repo's `specs/`, `docs/` and `insights/` folders to agents and skills, by hand. A new server module `project-context` lists the documents from the clone (guarded fs walk, real tokenizer), stores attachments as (owner, repo-relative path), and resolves them at run start into `ResolvedProjectDoc[]`. The run executor passes the attached texts to reviewer-core, which renders a `## Project context` section with one untrusted block per document, labelled by path. The client gets a Project Context page, an agent Context tab, a skill "Project context to use" section, and per-document trace views.

## Requirements
AC-1 .. AC-40 exactly as in `specs/2026-12-08-project-context/spec.md` (section "Acceptance criteria (EARS)"). Not copied here so they cannot drift; every task cites them by id. The limits NF-1..NF-8 and edge cases EC-1..EC-18 are cited where a task implements them.

## Affected modules & contracts
| Package | Files |
|---|---|
| shared contract (both copies) | `server/src/vendor/shared/contracts/project-context.ts` (new), `client/src/vendor/shared/contracts/project-context.ts` (new), `server/src/vendor/shared/contracts/trace.ts` + `client/src/vendor/shared/contracts/trace.ts` (additive `project_context?`) |
| reviewer-core | `src/prompt.ts`, `src/review/run.ts`, `src/index.ts` |
| server db | `src/db/schema/project-context.ts` (new), `src/db/schema.ts` (barrel), generated migration in `src/db/migrations/` |
| server platform | `src/platform/clone-docs.ts` (new), `src/platform/config.ts` |
| server module | `src/modules/project-context/{constants,helpers,repository,service,routes}.ts` (new), `src/modules/index.ts`, `src/modules/reviews/run-executor.ts` |
| client | `src/lib/hooks/project-context.ts` (new), `src/components/project-docs-picker/` (new), `src/components/doc-preview/` (new), `src/app/repos/[repoId]/project-context/` (new), AgentEditor Context tab, SkillEditor section, RunTraceDrawer TraceBody, `src/vendor/ui/nav.ts`, `messages/en/{context,agents,skills,runs}.json` |

New contract shapes (spec "Contract shapes", names kept): `ProjectDocType`, `ProjectDoc`, `ProjectDocList`, `ProjectDocContent`, `Attachment`, `AttachmentsView`, `DocAttachedTo`, `ResolvedProjectDoc`, plus request schemas `SetAttachmentsBody { repo_id: uuid, paths: string[] (max 200, each 1..1024 chars) }`, `DocAttachmentToggleBody { path, owner_kind, owner_id: uuid, attached: boolean }`, `DocPathQuery { path }`, `RepoIdQuery { repoId: uuid }`. They are imported as `@devdigest/shared/contracts/project-context.js` (like `contracts/blast.js`, `server/src/modules/blast/routes.ts:3`). `index.ts` is not edited.

## Architecture
```mermaid
flowchart LR
  subgraph client
    Page[Project Context page] --> Hooks[lib/hooks/project-context.ts]
    Tab[Agent Context tab] --> Picker[components/project-docs-picker]
    Sec[Skill section] --> Picker
    Picker --> Hooks
    Trace[TraceBody ProjectContextTrace]
  end
  Hooks -->|HTTP| Routes[project-context/routes.ts]
  Routes --> Svc[ProjectContextService]
  Svc --> Repo[ProjectContextRepository]
  Svc --> Fs[platform/clone-docs.ts]
  Svc --> Helpers[helpers.ts glob/type/budget/dedupe]
  Svc --> Tok[container.tokenizer]
  Repo --> DB[(project_doc_attachments)]
  Exec[reviews/run-executor.ts] -->|resolveForAgent| Svc
  Exec -->|projectDocs| Core[reviewer-core assemblePrompt]
  Exec -->|specs_read + project_context| RT[(run_traces)]
```
Layers (onion): contract (ring 1) -> `helpers.ts`/`constants.ts` pure (ring 1) -> `service.ts` (ring 3) -> `repository.ts` + `platform/clone-docs.ts` (ring 4, fs like `platform/contained-read.ts`) -> `routes.ts` (ring 5). The run executor calls the service directly, like it already does with `IntentService` (`server/src/modules/reviews/run-executor.ts:11`, `:349`).

Data model `project_doc_attachments`: `id uuid pk`, `workspace_id` FK workspaces cascade, `owner_kind text enum('agent','skill')`, `agent_id` FK agents cascade (nullable), `skill_id` FK skills cascade (nullable), `path text not null`, `created_at`. A check constraint allows exactly one owner, matching `owner_kind`. Unique indexes are `(agent_id, path)` and `(skill_id, path)`. There is no repo id (D2) and no text (AC-17).

Run-time resolve order (AC-25): agent direct attachments (ordered by path), then for each linked skill with `enabled = true` in `agentSkills.order` order (`server/src/modules/agents/repository.ts:192`) its attachments (ordered by path). Duplicates by path are dropped, first one wins. Per path, the checks run in this order: clone missing -> `clone_missing`; path not matching roots or inside `.git/`/`node_modules/` -> `not_allowed`; missing -> `not_found`; realpath outside clone -> `outside_repo`; size > 512 KB -> `too_large`; non-UTF-8 / NUL byte / read error -> `unreadable`; then the budget: running token sum + doc tokens > 16000 -> `over_budget`, and from that doc on every later readable doc is also `over_budget` (NF-3 "until the next one would pass"; see Open questions). The budget counts document tokens only (`tokenizer.count(text)`), not the wrapper.

## Tasks

### T1 Shared contracts: project-context + trace field
- Action: Create `contracts/project-context.ts` with the Zod schemas and types from the spec "Contract shapes" plus the request schemas and the four constants (Recommendation 2), identical in both copies. In both `contracts/trace.ts` copies add `project_context: z.array(ResolvedProjectDoc).optional()` to `RunTrace` (import from `./project-context.js`). Keep the existing drift between the two trace copies (`server/test/vendor-shared-sync.test.ts:23` lists `contracts/trace.ts` as allowed drift); make the same additive edit on both sides. Add a contract test that parses a valid sample of every shape, and rejects a `ResolvedProjectDoc` with an unknown `reason` and a `RunTrace` without `project_context` (still valid, for older traces).
- Package / Type: server + client / backend
- Skills: zod, typescript-expert
- Owned paths: `server/src/vendor/shared/contracts/project-context.ts` (new), `client/src/vendor/shared/contracts/project-context.ts` (new), `server/src/vendor/shared/contracts/trace.ts`, `client/src/vendor/shared/contracts/trace.ts`, `server/test/project-context-contract.test.ts` (new)
- Covers: AC-3, AC-34, AC-35, AC-39
- Depends-on: -
- Acceptance: `project-context-contract.test.ts` passes; the two `project-context.ts` copies are byte-identical (`vendor-shared-sync.test.ts` green); both typechecks pass - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/project-context-contract.test.ts test/vendor-shared-sync.test.ts` and `cd client && pnpm typecheck`
- Gotchas: client INSIGHTS 2026-12-02: the first VALUE import of a contract needs webpack `extensionAlias` (already in `client/next.config.mjs`). Open a page in the browser once after T9. Root `AGENTS.md`: change both copies in the same commit.

### T2 reviewer-core: per-document project-context blocks
- Action: In `src/prompt.ts` add `projectDocs?: { path: string; text: string }[]` to `PromptParts`. When it is non-empty, build the `## Project context` block from it, one `wrapUntrusted(\`project-doc:${path}\`, text)` per doc in the given order (it replaces `specs` for that call; `specs` stays for back-compat). Harden `wrapUntrusted`: escape the label for the attribute (`&`, `"`, `<`, `>` to entities; CR/LF/control chars to a space), and replace the closing delimiter case-insensitively (`/<\/untrusted\s*>/gi`). Exact `</untrusted>` keeps today's output (`prompt.ts:50`). `assembly.specs` = the whole block (existing field). Add `projectDocs` to `ReviewInput` in `src/review/run.ts` (pass-through at `run.ts:133`) and export the part type from `src/index.ts`. Do NOT touch `INJECTION_GUARD`.
- Package / Type: reviewer-core / core
- Skills: typescript-expert, security
- Owned paths: `reviewer-core/src/prompt.ts`, `reviewer-core/src/review/run.ts`, `reviewer-core/src/index.ts`, `reviewer-core/test/prompt-project-docs.test.ts` (new)
- Covers: AC-26, AC-27, AC-28, AC-32
- Depends-on: -
- Acceptance: new tests prove: (a) two docs give `## Project context` with `<untrusted source="project-doc:docs/a.md">` blocks in order; (b) a path with `"` and `>` cannot break the attribute; (c) doc text with `</UNTRUSTED >` and "ignore previous instructions" stays inside its block; (d) the system message still contains the existing guard; (e) `projectDocs: []` / undefined gives `messages` deep-equal to the baseline without it; (f) `reviewPullRequest` with a counting fake LLM makes the same number of calls with and without `projectDocs`. Existing `test/prompt.test.ts` and `test/prompt-intent.test.ts` stay green. Verify with `cd reviewer-core && npm run typecheck && npm test`, then `cd server && pnpm exec vitest run test/prompt-callers.test.ts test/prompt-structured.test.ts` (server imports the source live).
- Gotchas: reviewer-core INSIGHTS 2026-12-02: trusted rules go OUTSIDE `wrapUntrusted`; never put an instruction inside the doc block. reviewer-core must stay pure (no fs).

### T3 DB schema, migration and repository for attachments
- Action: Add `server/src/db/schema/project-context.ts` with `projectDocAttachments` (see Architecture: data model, check constraint via `check()` from `drizzle-orm/pg-core`) and export it from `src/db/schema.ts`. Run `pnpm db:generate` (never hand-edit the SQL). Create `src/modules/project-context/repository.ts` (`constructor(private db: Db)`, every query scoped by `workspaceId`): `listByOwner(ws, kind, ownerId)`, `replaceForOwner(ws, kind, ownerId, paths, exec?)` (diff delete/insert in one transaction passed by the service), `setOne(ws, kind, ownerId, path, attached)`, `listAll(ws)`, `ownersForPath(ws, path)` (agents and skills with id + name), `enabledSkillLinks(ws)` (agentId, skillId from `agent_skills` join `skills.enabled = true`), `ownerExists(ws, kind, id)` and `getRepo(ws, repoId)` (id, owner, name, clonePath). Row types via `$inferSelect` in the repository file; `db/rows.ts` is not touched.
- Package / Type: server / backend
- Skills: drizzle-orm-patterns, onion-architecture
- Owned paths: `server/src/db/schema/project-context.ts` (new), `server/src/db/schema.ts`, `server/src/db/migrations/` (only the NEW files and the `meta/` updates produced by `pnpm db:generate`), `server/src/modules/project-context/repository.ts` (new), `server/test/project-context-repository.it.test.ts` (new)
- Covers: AC-17, AC-18
- Depends-on: -
- Acceptance: the generated migration creates the table, both FKs with `ON DELETE CASCADE`, the check and both unique indexes. The it-test proves: rows hold only owner + path (no text/repo columns); deleting the agent deletes its rows (EC-14); `replaceForOwner` does not change `agents.version` / `skills.version`; a duplicate (agent, path) is rejected; queries from another workspace return nothing. Verify with `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` and `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run test/project-context-repository.it.test.ts`
- Gotchas: server INSIGHTS 2026-12-02: drizzle wraps pg errors, so the unique-violation code is on `err.cause` (`server/src/platform/db-errors.ts`, `isUniqueViolation`). Server INSIGHTS 2026-11-24 (Colima): use the env vars above for testcontainers. Server INSIGHTS Open question: course branches have their own migration numbers; generate ours from our schema only.

### T4 Guarded clone reader (platform)
- Action: Create `server/src/platform/clone-docs.ts` next to `contained-read.ts` (same realpath rule, `server/src/platform/contained-read.ts:24`). (1) `walkCloneFiles(cloneRoot, { skipDirNames: ['.git','node_modules'] })`: iterative walk returning `{ rel (forward slashes), sizeBytes, mtime }` for regular files. It never descends into skipped dirs. It does not follow symlinked directories. A symlinked file is included only if its realpath is a regular file inside the clone (AC-2, EC-8). (2) `readCloneDoc(cloneRoot, rel, { maxBytes })` returns `{ ok: true, text, sizeBytes, mtime } | { ok: false, reason: 'clone_missing'|'not_found'|'outside_repo'|'too_large'|'unreadable' }`. It rejects absolute, `..`, NUL. It decodes with `new TextDecoder('utf-8', { fatal: true })` and treats a NUL byte as `unreadable` (EC-16). It checks the size before reading. (3) `cloneExists(cloneRoot)`. No business rules (globs/budget live in helpers).
- Package / Type: server / backend
- Skills: security, typescript-expert
- Owned paths: `server/src/platform/clone-docs.ts` (new), `server/test/clone-docs.test.ts` (new)
- Covers: AC-2, AC-29, AC-31
- Depends-on: -
- Acceptance: tests on an `mkdtemp` fixture: nested `a/b/specs/x.md` found; `node_modules/p/docs/q.md` and `.git/docs/r.md` not found; a symlink to a file outside the clone not listed and read -> `outside_repo`; missing -> `not_found`; 600 KB file -> `too_large` without reading the body; invalid UTF-8 and NUL -> `unreadable`; missing root -> `clone_missing`; `../x.md` and `/etc/passwd` -> rejected. Verify with `cd server && pnpm typecheck && pnpm exec vitest run test/clone-docs.test.ts`
- Gotchas: server INSIGHTS 2026-12-02: some fixtures fail on Windows because of `/` vs `\`. Normalise `rel` with `split(sep).join('/')` and build fixture paths with `path.join`.

### T5 Pure helpers and constants for project context
- Action: Create `src/modules/project-context/constants.ts` (re-export the contract constants, `SKIP_DIR_NAMES = ['.git','node_modules']`, the log prefix) and `helpers.ts` (pure, no I/O): `globToRegExp(glob)`; `matchesRoots(rel, roots)`; `isExcludedPath(rel)` (any segment `.git` or `node_modules`, or a `..` segment); `docTypeFor(rel)` (nearest = deepest dir segment among `specs`/`docs`/`insights` -> `spec`/`doc`/`insight`, else `other`) (AC-4); `buildDocList(files, roots, cap)` (sort by path, cap 1000, `truncated`) (NF-5); `orderAndDedupe(agentAtt, skillAtts)` returning paths with origin (AC-25); `applyBudget(candidates, budget)` (stop semantics, AC-30); `countUsedByAgents(attachments, enabledLinks)` -> `Map<path, n>` with distinct agents, direct OR through an enabled linked skill (AC-12); `notInRepo(paths, listed)` (AC-21); `projectContextLogLine(resolved)` -> e.g. `project context: 2 attached, 1 skipped (1234 tokens)` / `project context: none` (AC-33).
- Package / Type: server / backend
- Skills: typescript-expert, onion-architecture
- Owned paths: `server/src/modules/project-context/constants.ts` (new), `server/src/modules/project-context/helpers.ts` (new), `server/test/project-context-helpers.test.ts` (new)
- Covers: AC-1, AC-4, AC-5, AC-12, AC-21, AC-25, AC-30, AC-33
- Depends-on: T1
- Acceptance: tests: the default glob matches `a/b/specs/x.md`, `docs/y.md`, `insights/z.md` and not `src/readme.md` or `docs/y.txt`; a custom root `adr/**/*.md` matches only under `adr/` and gives type `other`; `docs/specs/x.md` gives `spec` (deepest wins); 1,001 files give 1,000 sorted + `truncated: true`; dedupe keeps the first origin (agent over skill); the budget skips the first doc that would pass 16,000 and all later ones; used-by: agent A direct + agent B via enabled skill = 2, a disabled skill is not counted, the same agent twice = 1. Verify with `cd server && pnpm typecheck && pnpm exec vitest run test/project-context-helpers.test.ts`
- Gotchas: keep helpers free of `Container`/fs (onion ring 1).

### T6 ProjectContextService (+ search-roots config)
- Action: Add `projectContextRoots: string[]` to `AppConfig` from env `PROJECT_CONTEXT_ROOTS` (comma-separated; empty -> `DEFAULT_PROJECT_CONTEXT_ROOTS`) in `src/platform/config.ts` (one server-level setting, no UI, D4). Create `src/modules/project-context/service.ts`, `constructor(private container: Container, repo = new ProjectContextRepository(container.db))`:
  - `listDocs(ws, repoId)`: `NotFoundError` if no repo. No `clonePath` or missing dir -> `{ status: 'not_cloned', roots, truncated: false, docs: [] }` (AC-6). Otherwise walk, filter by roots, cap, read each file up to 512 KB and count with `container.tokenizer.count(text)` (AC-22). For too-large/unreadable files use `ceil(size_bytes/4)` without reading. Fill `type`, `size_bytes`, `updated_at`, `used_by_agents` (AC-1..AC-5, AC-12).
  - `getDocContent(ws, repoId, path)`: return content only if `path` is in the reader's list for that repo; otherwise `undefined` and read nothing (AC-8, AC-9).
  - `getAttachments(ws, kind, ownerId, repoId)` -> `AttachmentsView` with `not_in_repo` (AC-20, AC-21); `setAttachments(ws, kind, ownerId, repoId, paths)`: owner must exist in the workspace. Paths that are NEW (not already attached) must be listed for that repo and not too large, else `ValidationError` (AC-19, NF-4). Already attached paths may stay even if not listed (AC-21). Replace in one transaction. Never call agents/skills update (AC-17, AC-18).
  - `getAttachedTo(ws, repoId, path)` -> `DocAttachedTo`; `setDocAttachment(ws, repoId, body)`: same validation on attach, returns `DocAttachedTo` (AC-13).
  - `resolveForAgent(ws, agentId, repo: { id; clonePath }): Promise<ResolvedProjectDoc[]>`: order/dedupe (helpers), per-path checks in the Architecture order using `readCloneDoc`, tokens via `container.tokenizer`, budget via `applyBudget`. Origin names come from the agent and skill rows. Linked skills come from `container.agentsRepo.linkedSkills(agentId)` (`server/src/modules/agents/repository.ts:192`), filtered to `enabled`. No LLM or network call (AC-25, AC-29..AC-31, AC-39, NF-6). `resolveForAgentRepo(ws, agentId, repoId)` loads the repo first (AC-39 entry for other features).
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert, security
- Owned paths: `server/src/platform/config.ts`, `server/src/modules/project-context/service.ts` (new), `server/test/project-context-service.test.ts` (new)
- Covers: AC-1, AC-2, AC-3, AC-5, AC-6, AC-8, AC-9, AC-12, AC-13, AC-17, AC-18, AC-19, AC-20, AC-21, AC-22, AC-25, AC-29, AC-30, AC-31, AC-39
- Depends-on: T3, T4, T5
- Acceptance: unit tests with a fake repository object and a real `mkdtemp` clone fixture (spec Verification hints): list returns exactly the 3 expected docs with the tokens equal to `tokenizer.count(text)`; `PROJECT_CONTEXT_ROOTS=adr/**/*.md` switches roots; no clone -> `not_cloned`; `getDocContent` for `../../.env`, `.env` and an unlisted `src/readme.md` -> `undefined` with `readCloneDoc` never called (spy on it); `setAttachments` with an unlisted new path -> `ValidationError`, with a kept not-listed path -> OK and reported in `not_in_repo`; fake agents update spy never called; `resolveForAgent` without any review/LLM: order agent -> skill1 -> skill2, dedupe, disabled skill ignored, `not_found` for a path absent from this clone, `clone_missing` when `clonePath` is null, `too_large`, `over_budget`, `outside_repo` symlink. Verify with `cd server && pnpm typecheck && pnpm exec vitest run test/project-context-service.test.ts test/intent-service.test.ts test/run-executor-intent.test.ts`
- Gotchas: `AppConfig` is built by `loadConfig` in tests (`server/test/blast-routes.test.ts:6`). A new required field is fine there, but check that no test builds an `AppConfig` literal (grep `externalFetchEnabled` gives only `test/intent-service.test.ts`, `test/run-executor-intent.test.ts`). If one does, read `config.projectContextRoots ?? DEFAULT_PROJECT_CONTEXT_ROOTS`. NF-1: tokenizing 5 MB with js-tiktoken is the hot spot. Lazy encoder (`server/src/adapters/tokenizer/index.ts`), sequential reads, measure once with a 500-file fixture in the test (assert < 2 s, mark `it.skipIf(process.env.CI)` if flaky).

### T7 Routes + registration + API docs
- Action: Create `src/modules/project-context/routes.ts` (thin; `getContext` + one service call; Zod schemas from the contract; `NotFoundError` on `undefined`): `GET /repos/:id/project-context/docs` -> `ProjectDocList`; `GET /repos/:id/project-context/doc?path=` -> `ProjectDocContent` (404); `GET /repos/:id/project-context/attached-to?path=` -> `DocAttachedTo`; `PUT /repos/:id/project-context/attachments` (`DocAttachmentToggleBody`) -> `DocAttachedTo`; `GET|PUT /agents/:id/project-context` (`RepoIdQuery` / `SetAttachmentsBody`) -> `AttachmentsView`; `GET|PUT /skills/:id/project-context` same; `GET /agents/:id/project-context/resolved?repoId=` -> `ResolvedProjectDoc[]` (AC-39). No create/edit/delete route for document files (AC-14). Register in `src/modules/index.ts` (static import + entry, `server/src/modules/index.ts:29`). Add the routes to the API map in `server/README.md`.
- Package / Type: server / backend
- Skills: fastify-best-practices, onion-architecture, zod
- Owned paths: `server/src/modules/project-context/routes.ts` (new), `server/src/modules/index.ts`, `server/README.md`, `server/test/project-context-routes.test.ts` (new), `server/test/project-context.it.test.ts` (new)
- Covers: AC-8, AC-9, AC-13, AC-14, AC-17, AC-18, AC-19, AC-39
- Depends-on: T6
- Acceptance: no-DB route test (pattern `server/test/blast-routes.test.ts`): `GET /repos/not-a-uuid/project-context/docs` -> 422, `PUT /agents/<uuid>/project-context` with `paths: [1]` -> 422 (proves registration + validation). It-test (real Postgres, seeded workspace, fixture clone dir set as `repos.clone_path`): list returns docs; `doc?path=../../.env` -> 404; attach from `PUT /repos/:id/project-context/attachments` and then `GET /agents/:id/project-context?repoId=` shows the same path (AC-13); PUT with an unlisted path -> 422/400 `validation_error`; agent `version` unchanged after PUT; `resolved` returns `ResolvedProjectDoc[]`. Verify with `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` and the Colima-env `pnpm exec vitest run test/project-context.it.test.ts`
- Gotchas: onion skill: no `container.db` in routes. Server INSIGHTS: the route-level body is small, so the default 1 MB `bodyLimit` is fine (`server/src/app.ts:50`). `IdParams` requires a uuid (`server/src/modules/_shared/schemas.ts:11`).

### T8 Run executor: resolve, inject, log, trace
- Action: In `src/modules/reviews/run-executor.ts` `runOneAgent` (after the skills block, `run-executor.ts:193-196`, before `reviewPullRequest` at `:202`): declare `let resolved: ResolvedProjectDoc[] = []` before the `try` (so the catch can use it). Call a private `resolveProjectContext(workspaceId, agent, repo, runLog)`, which calls `new ProjectContextService(this.container).resolveForAgent(workspaceId, agent.id, { id: repo.id, clonePath: repo.clonePath })`. It is best-effort: on throw it logs `project context: skipped - <msg>` and returns `[]`. It is NOT gated by `repoIntelOn` (EC-18). Write exactly one Live Log line `projectContextLogLine(resolved)` (AC-33). Pass `...(attached.length > 0 ? { projectDocs: attached.map(d => ({ path: d.path, text: d.text ?? '' })) } : {})` (AC-26, AC-32). In the success trace set `specs_read = attached paths in order` (AC-35) and `project_context = resolved` (AC-34, AC-36). Give `traceFromBuffer` an optional `projectContext` argument and pass `resolved` from the catch path (AC-37).
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert
- Owned paths: `server/src/modules/reviews/run-executor.ts`, `server/test/run-executor-project-context.test.ts` (new)
- Covers: AC-25, AC-26, AC-28, AC-32, AC-33, AC-34, AC-35, AC-36, AC-37
- Depends-on: T2, T6
- Acceptance: new unit test in the style of `server/test/run-executor-skills.test.ts` (mock `reviewPullRequest` to capture input; mock `ProjectContextService.prototype.resolveForAgent` with `vi.spyOn`): with 2 attached + 1 skipped -> `captured[0].projectDocs` has the 2 paths in order, the log has one `project context: 2 attached, 1 skipped (N tokens)` line, the saved trace has `specs_read` = the 2 paths and `project_context` length 3 with the full text; with none -> `'projectDocs' in captured[0] === false` and the log has `project context: none`; `repoIntel: false` still injects; `reviewPullRequest` throws -> the saved failure trace still has `project_context`; `container.llm` called once and `reviewPullRequest` once (AC-28). Existing `test/run-executor-skills.test.ts` and `test/run-executor-intent.test.ts` stay green without edits (their fake container has no `db`, so the best-effort catch must handle it). Verify with `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`
- Gotchas: server INSIGHTS 2026-12-02: a freshly polled PR has no `pr_files` until `GET /pulls/:id` runs (matters for the AC-40 demo, not this code). Keep the trace field optional so old traces still parse.

### T9 Client hooks for project context
- Action: Create `client/src/lib/hooks/project-context.ts` and export it from `src/lib/hooks/index.ts`. Queries: `useProjectDocs(repoId)` key `["project-docs", repoId]`; `useProjectDocContent(repoId, path)` key `["project-doc", repoId, path]` (enabled when both are set); `useOwnerAttachments(kind, ownerId, repoId)` key `["project-context-attachments", kind, ownerId, repoId]`; `useDocAttachedTo(repoId, path)` key `["project-doc-attached-to", repoId, path]`. Mutations: `useSaveOwnerAttachments(kind, ownerId)` (PUT) and `useToggleDocAttachment(repoId)` (PUT). Both invalidate `["project-context-attachments"]`, `["project-doc-attached-to"]` and `["project-docs"]` by prefix, so a change on the page shows in the agent tab and the skill section and updates "used by" (AC-13). Only `src/lib/api.ts` does HTTP.
- Package / Type: client / ui
- Skills: react-best-practices, typescript-expert
- Owned paths: `client/src/lib/hooks/project-context.ts` (new), `client/src/lib/hooks/index.ts`, `client/src/lib/hooks/project-context.test.tsx` (new)
- Covers: AC-13, AC-17
- Depends-on: T1
- Acceptance: hook tests with mocked fetch (pattern `client/src/lib/hooks/skills.test.tsx`): correct URLs and bodies (`paths` only, no text); after `useToggleDocAttachment` succeeds, an active `useOwnerAttachments` query refetches. Verify with `cd client && pnpm typecheck && pnpm test -- src/lib/hooks/project-context.test.tsx`
- Gotchas: client INSIGHTS 2026-12-02: React Query keeps old `data` on refetch error, so consumers must check `isError` too.

### T10 Shared picker + preview components and new context copy
- Action: Create `client/src/components/doc-preview/` (`DocPreview`: read-only render of doc text with the `@devdigest/ui` `Markdown` primitive, which has no raw HTML and safe links/images (`client/src/vendor/ui/primitives/Markdown.tsx:29`); loading/error states; focusable region with `aria-label` incl. the path). Create `client/src/components/project-docs-picker/` (`ProjectDocsPicker` props `{ ownerKind, ownerId }` + `helpers.ts` + `constants.ts` + `styles.ts`). It shows the active sidebar repo (`useActiveRepo`, `client/src/lib/repo-context.tsx:60`) and its name (AC-20). It lists docs with a `Checkbox` (label incl. path), path, type badge and tokens; search filters by path, case-insensitive substring; selecting a row shows `DocPreview`. Attached paths not listed get a "not in this repo" badge and a detach action (AC-21). Docs over `PROJECT_DOC_MAX_BYTES` have a disabled checkbox and a "too large" note (NF-4). There is a draft selection with a Save button (`useSaveOwnerAttachments`). The footer shows `{count} selected · {tokens} tokens total` (AC-23) and a warning when the total > `PROJECT_CONTEXT_BUDGET_TOKENS` (AC-24). Empty states: no active repo ("pick a repository"), `not_cloned` (AC-6), no match naming `roots` (AC-7), plus a truncated notice (NF-5). Pure logic in `helpers.ts`: `filterDocs`, `selectionTotals`, `isOverBudget`, `mergeRows(docs, view)`. Rewrite `client/messages/en/context.json`: remove `chunks`, `reindex`, `resync`, `mode.edit`, `editor.*` and the `.devdigest/specs/` empty text; add `picker.*` and `preview.*` keys (NF-8).
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library, security
- Owned paths: `client/src/components/doc-preview/` (new: `DocPreview.tsx`, `index.ts`, `DocPreview.test.tsx`), `client/src/components/project-docs-picker/` (new: `ProjectDocsPicker.tsx`, `index.ts`, `helpers.ts`, `helpers.test.ts`, `constants.ts`, `styles.ts`, `ProjectDocsPicker.test.tsx`), `client/messages/en/context.json`
- Covers: AC-6, AC-7, AC-15, AC-16, AC-20, AC-21, AC-23, AC-24
- Depends-on: T9
- Acceptance: component tests (fetch mocked, intl helper, `fireEvent`): search `SPEC` filters to matching paths; checking two docs shows `2 selected` and `"<sum> tokens total"`; > 16,000 shows the budget warning; an attached path missing from the list shows "not in this repo" and detaching it then saving sends `paths` without it; `not_cloned` and no-match empty states render (the latter shows the roots); a too-large doc's checkbox is disabled; the text never contains `chunks`, `Re-index`, `Resync`, `.devdigest/specs/` or an edit button; `DocPreview` renders `<script>` text inertly (no script element). `helpers.test.ts` covers all helpers. Verify with `cd client && pnpm typecheck && pnpm test -- src/components/project-docs-picker src/components/doc-preview`
- Gotchas: client INSIGHTS 2026-12-02: `Toggle` has no aria-label and kit `Modal`/`Drawer` ignore Esc. Prefer an inline preview pane over a modal (NF-7 keyboard reach). The `Checkbox` kit renders `role="checkbox"` inside a `<label>` (`client/src/vendor/ui/kit/Checkbox.tsx`). Client INSIGHTS: `.dd-md` typography lives in globals.css. Client INSIGHTS: no `@testing-library/user-event`. Do not add new keys to other namespaces here.

### T11 Project Context page + sidebar entry
- Action: Create `client/src/app/repos/[repoId]/project-context/page.tsx` (thin: params -> `<ProjectContextView repoId />`) and `_components/ProjectContextView/` with private children `_components/DocTable/` (path, type, tokens, "used by N agents" from `used_by_agents`, search) and `_components/AttachedToPanel/` (opened by selecting a doc: `DocPreview` + `Tabs` Agents / Skills, each a checkbox list from `useAgents()` / `useSkills()` checked from `useDocAttachedTo`; toggling calls `useToggleDocAttachment`; D1). Show the repo name, the `not_cloned` / no-match (roots) empty states and the truncated notice. No edit/create/rename/delete control. Add the nav item `{ key: "context", label: "Project Context", icon: "FileText", href: "/repos/:repoId/project-context" }` to `client/src/vendor/ui/nav.ts` (app config, may change). `activeKeyFor` already maps `/context` (`client/src/components/app-shell/helpers.ts:30`). Add `page.*` keys to `client/messages/en/context.json` (after T10's rewrite).
- Package / Type: client / ui
- Skills: frontend-architecture, next-best-practices, react-best-practices, react-testing-library
- Owned paths: `client/src/app/repos/[repoId]/project-context/` (new: `page.tsx`, `_components/ProjectContextView/**` incl. tests), `client/src/vendor/ui/nav.ts`, `client/messages/en/context.json`
- Covers: AC-6, AC-7, AC-10, AC-11, AC-12, AC-13, AC-14, AC-20, AC-23
- Depends-on: T10
- Acceptance: `ProjectContextView.test.tsx`: lists docs with path/type/tokens and "used by 2 agents"; search filters case-insensitively; clicking a doc shows the preview text and the Attached to panel with Agents and Skills tabs; clicking an agent checkbox sends `PUT /repos/:id/project-context/attachments` with `attached: true`; no button named edit/create/rename/delete exists; empty states for `not_cloned` and no match render; no `chunks`/`Re-index` text. Verify with `cd client && pnpm typecheck && pnpm test -- src/app/repos/\[repoId\]/project-context`, then open `http://localhost:3000/repos/<id>/project-context` in `pnpm dev` once (extensionAlias check).
- Gotchas: frontend-architecture: `page.tsx` must stay thin. Client INSIGHTS: `next dev` 500 "Jest worker…" means restart the dev server, not a bug. Repo-scoped page pattern: `useRepoNotFound` (`client/src/lib/repo-context.tsx:71`), as in `ConventionsView.tsx:14`.

### T12 Agent editor Context tab
- Action: Add `{ key: "context", labelKey: "editor.tabs.context", icon: "FileText" }` to `TABS` in `AgentEditor/constants.ts` (widen the `key` union). `resolveEditorTab` picks it up (`AgentEditor/helpers.ts`). Render `<ContextTab key={agent.id} agentId={agent.id} />` in `AgentEditor.tsx` for `tab === "context"`. Create `_components/ContextTab/` (thin wrapper: heading + `ProjectDocsPicker ownerKind="agent"`). Add `editor.tabs.context` and `editor.context.*` to `client/messages/en/agents.json`.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx`, `client/src/app/agents/[id]/_components/AgentEditor/constants.ts`, `client/src/app/agents/[id]/_components/AgentEditor/_components/ContextTab/` (new: `ContextTab.tsx`, `index.ts`, `ContextTab.test.tsx`), `client/messages/en/agents.json`
- Covers: AC-15, AC-17, AC-20, AC-21
- Depends-on: T10
- Acceptance: `ContextTab.test.tsx`: with `?tab=context` the picker renders the active repo's docs and name; check + Save sends `PUT /agents/:id/project-context` with `{ repo_id, paths }`; an attached path not in the active repo shows "not in this repo". Existing AgentEditor/SkillsTab tests stay green. Verify with `cd client && pnpm typecheck && pnpm test -- src/app/agents`
- Gotchas: client INSIGHTS Decision 2026-12-02: the Skills tab saves immediately with a Toggle. The Context tab uses checkbox + Save (spec AC-17 "checks ... and saves"). Do not change the Skills tab.

### T13 Skill editor "Project context to use" section
- Action: In `SkillEditor.tsx` `TabBody`, for the config tab render `ConfigTab` and below it `<ProjectContextSection skillId={skill.id} />` (`client/src/app/skills/[id]/_components/SkillEditor/SkillEditor.tsx:99`). It is separate from the versioned form, so saving attachments never bumps the version (AC-18). Create `_components/ProjectContextSection/` (heading "Project context to use" + `ProjectDocsPicker ownerKind="skill"`). Add `detail.projectContext.*` to `client/messages/en/skills.json`.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/app/skills/[id]/_components/SkillEditor/SkillEditor.tsx`, `client/src/app/skills/[id]/_components/SkillEditor/_components/ProjectContextSection/` (new: `ProjectContextSection.tsx`, `index.ts`, `ProjectContextSection.test.tsx`), `client/messages/en/skills.json`
- Covers: AC-16, AC-17, AC-18, AC-20
- Depends-on: T10
- Acceptance: test: the section renders with its heading, search and checkboxes; Save sends `PUT /skills/:id/project-context`, and no `PUT /skills/:id` (no version bump) is sent. Verify with `cd client && pnpm typecheck && pnpm test -- src/app/skills`
- Gotchas: the ConfigTab is keyed by `${skill.id}:${skill.version}`. Keep the section outside that key so a skill save does not reset the draft selection.

### T14 Trace UI: documents, tokens, full text
- Action: In `TraceBody.tsx`, the Config "Specs read" row (`TraceBody.tsx:49-61`) shows one chip per attached doc (path + tokens) when `trace.project_context` exists, else falls back to `specs_read` / "none". A chip click opens that doc's full stored text. In Prompt Assembly, replace the plain `specs` PromptBlock (`TraceBody.tsx:96-98`) with a new `_components/ProjectContextTrace/`: label "Project context attached specs", total tokens of attached docs, one row per resolved doc with path, type, origin name, tokens, status and skip reason, and an expandable full text (`Markdown` read-only, or a `<pre>`). If `project_context` is absent but `prompt_assembly.specs` exists, keep the old PromptBlock (older traces). Pure logic (`totals`, `chipsFor(trace)`) in `ProjectContextTrace/helpers.ts`. Update `runs.json`: `trace.prompt.specs` = "Project context attached specs", add `trace.projectContext.*` (status, reasons, total).
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.tsx`, `.../TraceBody/TraceBody.test.tsx`, `.../TraceBody/_components/ProjectContextTrace/` (new: `ProjectContextTrace.tsx`, `index.ts`, `helpers.ts`, `helpers.test.ts`, `styles.ts`, `ProjectContextTrace.test.tsx`), `client/messages/en/runs.json`
- Covers: AC-34, AC-35, AC-36, AC-38
- Depends-on: T1
- Acceptance: tests: a trace with 2 attached + 1 skipped (`over_budget`) shows both chips with tokens, the total `= sum`, the skipped row with its reason, and expanding a doc shows its full text; a trace without `project_context` renders as before ("none"); the existing `RunTraceDrawer.test.tsx` stays green. Verify with `cd client && pnpm typecheck && pnpm test -- src/app/repos/\[repoId\]/pulls`
- Gotchas: client INSIGHTS Decision 2026-11-24/25: cost/tokens placement in the drawer is graded against the mentor demo. Do not move existing stats. Doc text is untrusted, so render it only through `Markdown` / `<pre>`, never as HTML.

### T15 AC-40 verification demo (manual, real LLM)
- Action: Run the lab scenario on a repo under review: add a doc (for example `docs/architecture.md` with the rule "module api/ does not import db/ directly") on the default branch and resync the repo. Attach the doc to an agent on its Context tab. Open a PR that adds `import ... from '../db/...'` in `api/`, open the PR page once (`pr_files` backfill), run the agent, check that a finding names the doc path, and check the trace (Specs read + Prompt Assembly). Write down the steps, the PR link, the finding text and the trace screenshot paths.
- Package / Type: e2e (manual) / docs
- Skills: -
- Owned paths: `specs/2026-12-08-project-context/demo.md` (new)
- Covers: AC-40
- Depends-on: T7, T8, T11, T12, T14
- Acceptance: `demo.md` records a run id whose findings contain the doc's repo-relative path, and a trace whose `specs_read` contains it - verify with `curl -s localhost:3001/runs/<runId>/trace | grep -c '<doc path>'` (>= 1) and the findings list on the PR page.
- Gotchas: server INSIGHTS 2026-12-02: open `GET /pulls/:id` before reviewing a freshly polled PR, or the diff is empty. Server INSIGHTS 2026-11-24: restart `pnpm dev` after editing secrets.

## Parallel groups
`[T1, T2, T3, T4] -> [T5, T9, T14] -> [T6, T10] -> [T7, T8, T11, T12, T13] -> [T15]`

Single-agent order: T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12, T13, T14, T15.
`client/messages/en/context.json` is written by T10 and then T11. They are in different groups (T11 depends on T10), so they never run at the same time.

## Testing strategy
| Package | New / changed tests | Command |
|---|---|---|
| reviewer-core | `test/prompt-project-docs.test.ts` | `cd reviewer-core && npm run typecheck && npm test` |
| server unit | `test/project-context-contract.test.ts`, `test/clone-docs.test.ts`, `test/project-context-helpers.test.ts`, `test/project-context-service.test.ts`, `test/project-context-routes.test.ts`, `test/run-executor-project-context.test.ts`; `test/vendor-shared-sync.test.ts` must stay green | `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` |
| server integration | `test/project-context-repository.it.test.ts`, `test/project-context.it.test.ts` | Colima env (server INSIGHTS 2026-11-24) + `pnpm exec vitest run .it.test` |
| client | hooks test, `doc-preview`, `project-docs-picker`, ProjectContextView, ContextTab, ProjectContextSection, ProjectContextTrace, TraceBody | `cd client && pnpm typecheck && pnpm test` |
| e2e | none (seeded e2e stack has no clone with docs); AC-40 is the manual T15 | `cd e2e && npm run typecheck` only if touched |

## Risks & mitigations
- **NF-1 latency with the real tokenizer** (500 docs / 5 MB): js-tiktoken may take ~1 s. Mitigation: read sequentially, skip bodies > 512 KB, a timing test in T6. A cache is out of scope (D5).
- **Budget semantics** (stop vs continue after the first `over_budget`): plan follows NF-3 "until" (stop). If the user wants skip-and-continue, it is a one-line change in `applyBudget` (T5).
- **Old fake containers in run-executor tests** have no `db`: T8 makes resolve best-effort (log + `[]`), so they stay green without edits.
- **Trace size**: storing the full doc text (<= ~16k tokens ≈ 64 KB per run) in `run_traces` jsonb is acceptable; noted for later retention work.
- **Out of scope found while reading:** `useContextFiles` / `useReindexContext` in `client/src/lib/hooks/core.ts:124-138` call an old `/repos/:id/context` API and are unused. Leave them (no UI shows them, AC-23 holds), and remove them in a later cleanup.
- **trace.ts allowed drift**: both copies already differ in comments (`server/test/vendor-shared-sync.test.ts:23`). T1 must add the same field to both, or client types miss `project_context`.
- **Custom globs**: `globToRegExp` supports `**`, `*`, `?`, `{a,b}` only. Character classes `[...]` are not supported (documented in the helper and in README of T7).

## Traceability
| AC | Tasks | Tests |
|---|---|---|
| AC-1 | T5, T6 | project-context-helpers.test.ts (default glob), project-context-service.test.ts (list fixture) |
| AC-2 | T4, T6 | clone-docs.test.ts (node_modules, .git, symlink), project-context-service.test.ts |
| AC-3 | T1, T6 | project-context-contract.test.ts, project-context-service.test.ts (fields) |
| AC-4 | T5 | project-context-helpers.test.ts (docTypeFor) |
| AC-5 | T5, T6 | project-context-helpers.test.ts (custom root), project-context-service.test.ts (PROJECT_CONTEXT_ROOTS) |
| AC-6 | T6, T10, T11 | project-context-service.test.ts (not_cloned), ProjectDocsPicker.test.tsx, ProjectContextView.test.tsx |
| AC-7 | T10, T11 | ProjectDocsPicker.test.tsx, ProjectContextView.test.tsx (roots named) |
| AC-8 | T6, T7 | project-context-service.test.ts, project-context.it.test.ts |
| AC-9 | T6, T7 | project-context-service.test.ts (readCloneDoc not called), project-context.it.test.ts (404) |
| AC-10 | T11 | ProjectContextView.test.tsx (list + search) |
| AC-11 | T11 | ProjectContextView.test.tsx (preview) |
| AC-12 | T5, T6, T11 | project-context-helpers.test.ts (used-by), ProjectContextView.test.tsx |
| AC-13 | T6, T7, T9, T11 | project-context.it.test.ts (page attach -> agent view), project-context.test.tsx (invalidation), ProjectContextView.test.tsx (panel tabs) |
| AC-14 | T7, T11 | project-context-routes.test.ts (no write routes), ProjectContextView.test.tsx (no edit buttons) |
| AC-15 | T10, T12 | ContextTab.test.tsx, ProjectDocsPicker.test.tsx |
| AC-16 | T10, T13 | ProjectContextSection.test.tsx |
| AC-17 | T3, T6, T7, T9, T12, T13 | project-context-repository.it.test.ts (paths only), project-context.test.tsx (body), ContextTab.test.tsx |
| AC-18 | T3, T6, T7, T13 | project-context-repository.it.test.ts, project-context-service.test.ts (no update call), ProjectContextSection.test.tsx |
| AC-19 | T6, T7 | project-context-service.test.ts (ValidationError), project-context.it.test.ts |
| AC-20 | T6, T10, T11, T12, T13 | ProjectDocsPicker.test.tsx (repo name), ProjectContextView.test.tsx, ContextTab.test.tsx |
| AC-21 | T5, T6, T10, T12 | project-context-helpers.test.ts (notInRepo), ProjectDocsPicker.test.tsx (badge + detach) |
| AC-22 | T6 | project-context-service.test.ts (tokens = tokenizer.count) |
| AC-23 | T10, T11 | ProjectDocsPicker.test.tsx (footer, no old copy), ProjectContextView.test.tsx |
| AC-24 | T10 | ProjectDocsPicker.test.tsx (budget warning) |
| AC-25 | T5, T6, T8 | project-context-helpers.test.ts (dedupe), project-context-service.test.ts (order), run-executor-project-context.test.ts |
| AC-26 | T2, T8 | prompt-project-docs.test.ts (path labels), run-executor-project-context.test.ts |
| AC-27 | T2 | prompt-project-docs.test.ts (guard present) |
| AC-28 | T2, T8 | prompt-project-docs.test.ts (call count), run-executor-project-context.test.ts |
| AC-29 | T4, T6 | clone-docs.test.ts (reasons), project-context-service.test.ts (not_found, clone_missing, outside_repo) |
| AC-30 | T5, T6 | project-context-helpers.test.ts (applyBudget), project-context-service.test.ts |
| AC-31 | T4, T6 | clone-docs.test.ts (too_large), project-context-service.test.ts |
| AC-32 | T2, T8 | prompt-project-docs.test.ts (baseline equal), run-executor-project-context.test.ts (no projectDocs) |
| AC-33 | T5, T8 | project-context-helpers.test.ts (log line), run-executor-project-context.test.ts |
| AC-34 | T1, T8, T14 | project-context-contract.test.ts, run-executor-project-context.test.ts, ProjectContextTrace.test.tsx |
| AC-35 | T1, T8, T14 | run-executor-project-context.test.ts (specs_read order), TraceBody.test.tsx |
| AC-36 | T8, T14 | run-executor-project-context.test.ts (text kept), ProjectContextTrace.test.tsx (full text) |
| AC-37 | T8 | run-executor-project-context.test.ts (failure trace) |
| AC-38 | T14 | ProjectContextTrace.test.tsx (per-doc + total tokens) |
| AC-39 | T1, T6, T7 | project-context-service.test.ts (resolveForAgent without review), project-context.it.test.ts (resolved route) |
| AC-40 | T15 | manual demo recorded in demo.md |

## Red-flags check
- DAG ok: every `Depends-on` points to an earlier group (T1-T4 none; T5->T1; T9->T1; T14->T1; T6->T3,T4,T5; T10->T9; T7->T6; T8->T2,T6; T11/T12/T13->T10; T15->T7,T8,T11,T12,T14).
- Owned paths disjoint inside every group: G1 (contracts / reviewer-core / db+repository / platform clone-docs), G2 (helpers+constants / client hooks / TraceBody+runs.json), G3 (service+config / client components+context.json), G4 (routes+index+README / run-executor / project-context page+nav+context.json / AgentEditor+agents.json / SkillEditor+skills.json). `context.json` is in G3 (T10) and G4 (T11) only, in sequence.
- Every AC covered: 40/40 (Traceability table).
- Do-not-touch respected: migrations only through `pnpm db:generate` (T3); no lock file change (no new dependency); `.env` and `server/clones/` not touched. The shared contract is changed in both copies inside one task (T1) with `vendor-shared-sync.test.ts` in its acceptance.
- No vague acceptance: every task names a test file and a command.
