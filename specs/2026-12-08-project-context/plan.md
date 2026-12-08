# Project Context Folder - Implementation Plan
Spec: specs/2026-12-08-project-context/spec.md (status approved, 40 AC)
Branch: `lab/l05-sdd` · Execution mode: **multi-agent** (parallel implementers per group; every task carries its own unit tests in its Owned paths - test-writer is off).
Revision 2 (2026-12-08): cross-model review applied, see the last section.

## Recommendations
Advice only, not new requirements.
1. **Own table, not jsonb columns.** The course reference (`origin/lesson-5-lab/sdd-finish`) stores `attached_doc_paths` on `agents`/`skills`. Use a separate `project_doc_attachments` table instead: delete cascade (cascade, удаление тянет за собой связанные строки) comes from the FKs (EC-14), "used by N agents" is one query (AC-12), and the agent/skill `version` is never touched (AC-18), because `AgentsRepository.update` snapshots a version (`server/src/modules/agents/repository.ts:112`, `:148`).
2. **Shared limits in the contract.** Put `DEFAULT_PROJECT_CONTEXT_ROOTS`, `PROJECT_CONTEXT_BUDGET_TOKENS = 16000`, `PROJECT_DOC_MAX_BYTES = 512*1024` and `PROJECT_DOC_LIST_CAP = 1000` in the new contract file. Server and client then read one source (same pattern as `SKILL_IMPORT_MAX_BYTES`, `server/src/modules/skills/constants.ts:1`).
3. **No new dependency for globs.** `minimatch`/`picomatch` are only transitive in `server/node_modules` (not in `server/package.json`). Adding one would change the lock file. A small pure `globToRegExp` in `helpers.ts` supports `**`, `*`, `?`, `{a,b}` and THROWS on any other glob syntax (`[`, `!`, `(`, `+(`, `@(`), so an unsupported custom root fails loudly instead of silently matching less.
4. **Do NOT edit `INJECTION_GUARD` or `wrapUntrusted`** (`reviewer-core/src/prompt.ts:16`, `:48`). Both are used by every prompt, so any change breaks AC-32 ("identical to today's prompt"). Project documents get their OWN wrapper with their own escaping. AC-27 only needs the existing guard to be present.
5. **Run-time resolve per path, not a full walk.** At run start, check each attached path on its own (glob check, then a guarded read). Do not re-list the clone. This keeps NF-2 (<= 500 ms for 20 docs).
6. **Reference pitfalls to avoid:** the reference counts tokens as `ceil(bytes/4)` without reading files (breaks AC-22), lets the user edit documents (breaks AC-14 / non-goals), labels blocks `spec-0..n` with no path (breaks AC-26), and has no `not_in_repo` (breaks AC-21).

## Overview
Reviewers can attach Markdown documents from the reviewed repo's `specs/`, `docs/` and `insights/` folders to agents and skills, by hand. A new server module `project-context` lists the documents from the clone (guarded fs walk, real tokenizer), stores attachments as (owner, repo-relative path), and resolves them at run start into `ResolvedProjectDoc[]` (a service API that other features can call, AC-39). The run executor passes the attached texts to reviewer-core, which renders a `## Project context` section: one trusted cite rule, then one untrusted block per document, labelled by path. The client gets a Project Context page, an agent Context tab, a skill "Project context to use" section, and per-document trace views.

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

New contract shapes (spec "Contract shapes", names kept; additive fields marked +):
- `ProjectDocType`, `ProjectDoc` (+ `tokens_estimated: boolean`: true when `tokens` is a byte estimate `ceil(size_bytes/4)` because the file is over 512 KB or unreadable, not a tokenizer result), `ProjectDocList`, `ProjectDocContent` (+ `truncated: boolean`, see T6 preview), `Attachment`, `AttachmentsView`, `DocAttachedTo`, `ResolvedProjectDoc`.
- Request schemas: `SetAttachmentsBody { repo_id: uuid, paths: string[] (max PROJECT_DOC_LIST_CAP = 1000, each 1..1024 chars), detach: string[] (max 1000, default []) }`, `DocAttachmentToggleBody { path, owner_kind, owner_id: uuid, attached: boolean }`, `DocPathQuery { path }`, `RepoIdQuery { repoId: uuid }`.
- They are imported as `@devdigest/shared/contracts/project-context.js` (like `contracts/blast.js`, `server/src/modules/blast/routes.ts:3`). `index.ts` is not edited.

API surface (frozen here so T7 and T9 can run in parallel groups without drift):
| Method + path | Body / query | Response | Errors |
|---|---|---|---|
| `GET /repos/:id/project-context/docs` | - | `ProjectDocList` | 404 repo not in workspace |
| `GET /repos/:id/project-context/doc` | `?path=` | `ProjectDocContent` | 404 not listed |
| `GET /repos/:id/project-context/attached-to` | `?path=` | `DocAttachedTo` | 404 repo |
| `PUT /repos/:id/project-context/attachments` | `DocAttachmentToggleBody` | `DocAttachedTo` | 404 owner/repo, 422 `validation_error` (unlisted / too large on attach) |
| `GET /agents/:id/project-context` | `?repoId=` | `AttachmentsView` | 404 |
| `PUT /agents/:id/project-context` | `SetAttachmentsBody` | `AttachmentsView` | 404, 422 |
| `GET /skills/:id/project-context`, `PUT ...` | same as agents | `AttachmentsView` | 404, 422 |
There is no HTTP endpoint that returns resolved documents with text; AC-39 is the service method `resolveForAgentRepo` (T6).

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
  Exec -->|projectDocs| Core[reviewer-core renderProjectDoc + assemblePrompt]
  Exec -->|specs_read + project_context rendered| RT[(run_traces)]
```
Layers (onion): contract (ring 1) -> `helpers.ts`/`constants.ts` pure (ring 1) -> `service.ts` (ring 3) -> `repository.ts` + `platform/clone-docs.ts` (ring 4, fs like `platform/contained-read.ts`) -> `routes.ts` (ring 5). The run executor calls the service, like it already does with `IntentService` (`server/src/modules/reviews/run-executor.ts:11`, `:349`). Only the review run path injects project context: `ReviewRunExecutor` is the only caller of `reviewPullRequest` in `server/src` (and there is none in `mcp-server/src`), and every trace it writes has `source: 'local'` (`run-executor.ts:279`, `:462`). T8 adds a scope test that keeps it so.

Data model `project_doc_attachments`: `id uuid pk`, `workspace_id` FK workspaces cascade, `owner_kind text enum('agent','skill')`, `agent_id` FK agents cascade (nullable), `skill_id` FK skills cascade (nullable), `path text not null`, `created_at`. A check constraint allows exactly one owner, matching `owner_kind`. Unique indexes are `(agent_id, path)` and `(skill_id, path)`. There is no repo id (D2) and no text (AC-17). Same-workspace rule: the repository never takes `workspace_id` from the caller on insert. It copies it from the owner row in the same statement (`INSERT ... SELECT workspace_id FROM agents WHERE id = $owner AND workspace_id = $ws`), so a row cannot point to an owner of another workspace. The service also checks the owner and the repo in the workspace before every read or write.

Attachment save semantics (AC-13, AC-17, AC-19, AC-21):
- **Editor save (agent tab, skill section)** = replace scoped to the repo-visible set. Let `L` = paths the reader lists for `repo_id` now, and `C` = the owner's current attachments. The new set is `(C \ L) ∪ (paths ∩ L) \ detach`. So a save only changes paths that the editor can see in the list. Attachments for paths outside this repo's list are kept, unless the user detached them explicitly (`detach`, the "not in this repo" rows, AC-21). A new path in `paths` that is not in `L`, or is over 512 KB, gives 422 (AC-19, NF-4). `paths` holds at most 1,000 items, which equals the list cap (NF-5). So every save from the editor can carry the full visible selection and round-trips, even when the page has added many attachments. There is no separate per-owner cap; the run budget (NF-3) limits what reaches the prompt.
- **Page** = per-path toggle (`attached: true|false`), add or remove one row. It never replaces a set.
- The client binds the editor draft to the repo it was loaded for (the picker is keyed by `repoId` and resets on a repo switch), so a stale draft from another repo is never sent. There are no revision tokens. Last write wins per path, which is acceptable for a local-first single-user app.

Run-time resolve order (AC-25): agent direct attachments (ordered by path), then for each linked skill with `enabled = true` in `agentSkills.order` order (`server/src/modules/agents/repository.ts:192`) its attachments (ordered by path). Duplicates by path are dropped, first one wins. Per path, the checks run in this order:
1. clone missing -> `clone_missing`
2. path not matching a configured root, or not `.md`, or a requested-path segment `.git`/`node_modules`/`..` -> `not_allowed`
3. missing -> `not_found`
4. realpath outside the clone -> `outside_repo`
5. realpath target has a `.git`/`node_modules` segment, or is not a regular file -> `not_allowed`
6. size > 512 KB (checked on the open handle and again while reading) -> `too_large`
7. non-UTF-8, NUL byte or read error -> `unreadable`
8. budget: running token sum + doc tokens > 16,000 -> `over_budget`. From that doc on, every later readable doc is also `over_budget` (NF-3 "until the next one would pass"; confirmed by the coordinator).

The budget counts document tokens only (`tokenizer.count(text)`), not the wrapper.

## Tasks

### T1 Shared contracts: project-context + trace field
- Action: Create `contracts/project-context.ts` with the Zod schemas and types from the spec "Contract shapes", the additive fields (`ProjectDoc.tokens_estimated`, `ProjectDocContent.truncated`), the request schemas from "Affected modules & contracts" and the four constants (Recommendation 2), identical in both copies. In both `contracts/trace.ts` copies add `project_context: z.array(ResolvedProjectDoc).optional()` to `RunTrace` (import from `./project-context.js`). Keep the existing drift between the two trace copies (`server/test/vendor-shared-sync.test.ts:23` lists `contracts/trace.ts` as allowed drift); make the same additive edit on both sides. Add a contract test: a valid sample of every shape parses; a `ResolvedProjectDoc` with an unknown `reason` is rejected; an OLD `RunTrace` sample without `project_context` parses successfully (older traces); `SetAttachmentsBody` without `detach` parses with `detach: []`; 1,001 `paths` are rejected.
- Package / Type: server + client / backend
- Skills: zod, typescript-expert
- Owned paths: `server/src/vendor/shared/contracts/project-context.ts` (new), `client/src/vendor/shared/contracts/project-context.ts` (new), `server/src/vendor/shared/contracts/trace.ts`, `client/src/vendor/shared/contracts/trace.ts`, `server/test/project-context-contract.test.ts` (new)
- Covers: AC-3, AC-34, AC-35, AC-39
- Depends-on: -
- Acceptance: `project-context-contract.test.ts` passes; the two `project-context.ts` copies are byte-identical (`vendor-shared-sync.test.ts` green); both typechecks pass - verify with `cd server && pnpm typecheck && pnpm exec vitest run test/project-context-contract.test.ts test/vendor-shared-sync.test.ts` and `cd client && pnpm typecheck`
- Gotchas: client INSIGHTS 2026-12-02: the first VALUE import of a contract needs webpack `extensionAlias` (already in `client/next.config.mjs`). Open a page in the browser once after T9. Root `AGENTS.md`: change both copies in the same commit.

### T2 reviewer-core: project-document renderer and section
- Action: FIRST add `reviewer-core/test/prompt-baseline.test.ts` and run it on the UNCHANGED code. It holds literal expected strings for `assemblePrompt` with fixed inputs (with skills, PR description, intent, callers, repo map; and a minimal one), so a no-context prompt is proven byte-identical before and after. Then in `src/prompt.ts`:
  - Add exported `renderProjectDoc(path, text): string`. It returns `<untrusted source="project-doc:${escAttr(path)}">\n${escBody(text)}\n</untrusted>`. `escAttr` turns `&`, `"`, `<`, `>` into entities and CR/LF/control chars into a space. `escBody` replaces the closing delimiter case-insensitively (`/<\/untrusted\s*>/gi` -> `<\/untrusted>`). This escaping is scoped to project documents only; `wrapUntrusted` and `INJECTION_GUARD` stay byte-for-byte unchanged.
  - Add exported `PROJECT_CONTEXT_CITE_RULE` (trusted, one line): "When a finding relies on a project document below, name that document's path in the finding."
  - Add `projectDocs?: { path: string; text: string }[]` to `PromptParts`. When it is non-empty, the `## Project context` section is `PROJECT_CONTEXT_CITE_RULE` + `\n` + the `renderProjectDoc` blocks joined by `\n\n`, in the given order. It replaces `specs` for that call; `specs` stays for back-compat. The rule sits OUTSIDE the untrusted blocks and only exists when docs are present, so AC-32 holds. `assembly.specs` = the whole section (existing field).
  - Add `projectDocs` to `ReviewInput` in `src/review/run.ts` (pass-through at `run.ts:133`) and export `renderProjectDoc`, `PROJECT_CONTEXT_CITE_RULE` and the part type from `src/index.ts`.
- Package / Type: reviewer-core / core
- Skills: typescript-expert, security
- Owned paths: `reviewer-core/src/prompt.ts`, `reviewer-core/src/review/run.ts`, `reviewer-core/src/index.ts`, `reviewer-core/test/prompt-baseline.test.ts` (new), `reviewer-core/test/prompt-project-docs.test.ts` (new)
- Covers: AC-26, AC-27, AC-28, AC-32, AC-40
- Depends-on: -
- Acceptance: the new tests prove:
  - (a) `prompt-baseline.test.ts` is green before AND after the change, and `projectDocs: []` / undefined gives output byte-equal to the same baseline.
  - (b) Two docs give `## Project context`, then the cite rule, then `<untrusted source="project-doc:docs/a.md">` blocks in order.
  - (c) A path with `"` and `>` cannot break the attribute.
  - (d) Doc text with `</UNTRUSTED >` and "ignore previous instructions" stays inside its block.
  - (e) The system message still contains the existing guard.
  - (f) Each `renderProjectDoc(path, text)` output appears verbatim in `assembly.specs`.
  - (g) `reviewPullRequest` with a counting fake LLM makes the same number of calls with and without `projectDocs`.
  - Existing `test/prompt.test.ts` and `test/prompt-intent.test.ts` stay green.
  - Verify with `cd reviewer-core && npm run typecheck && npm test`, then `cd server && pnpm exec vitest run test/prompt-callers.test.ts test/prompt-structured.test.ts` (server imports the source live).
- Gotchas: reviewer-core INSIGHTS 2026-12-02: trusted rules go OUTSIDE the untrusted wrapper (same pattern as `INTENT_SCOPE_RULE`, `prompt.ts:35`). reviewer-core must stay pure (no fs).

### T3 DB schema, migration and repository for attachments
- Action: Add `server/src/db/schema/project-context.ts` with `projectDocAttachments` (see Architecture: data model, check constraint via `check()` from `drizzle-orm/pg-core`) and export it from `src/db/schema.ts`. Run `pnpm db:generate` (never hand-edit the SQL). Create `src/modules/project-context/repository.ts` (`constructor(private db: Db)`, every query scoped by `workspaceId`):
  - `listByOwner(ws, kind, ownerId)`
  - `applyOwnerChange(ws, kind, ownerId, { add: string[], remove: string[] }, exec?)`: insert-select that takes `workspace_id` from the owner row filtered by `ws` (Architecture: same-workspace rule), and delete scoped by owner + ws. It runs in the transaction passed by the service.
  - `setOne(ws, kind, ownerId, path, attached)` (same insert-select)
  - `listAll(ws)`
  - `ownersForPath(ws, path)` (agents and skills with id + name)
  - `enabledSkillLinks(ws)` (agentId, skillId from `agent_skills` join `skills` where `enabled = true` and `skills.workspace_id = ws`)
  - `ownerExists(ws, kind, id)`
  - `getRepo(ws, repoId)` (id, owner, name, clonePath)
  - Row types via `$inferSelect` in the repository file; `db/rows.ts` is not touched.
- Package / Type: server / backend
- Skills: drizzle-orm-patterns, onion-architecture
- Owned paths: `server/src/db/schema/project-context.ts` (new), `server/src/db/schema.ts`, `server/src/db/migrations/` (only the NEW files and the `meta/` updates produced by `pnpm db:generate`), `server/src/modules/project-context/repository.ts` (new), `server/test/project-context-repository.it.test.ts` (new)
- Covers: AC-17, AC-18
- Depends-on: -
- Acceptance: the generated migration creates the table, both FKs with `ON DELETE CASCADE`, the check and both unique indexes. The it-test proves:
  - rows hold only owner + path (no text/repo columns);
  - deleting the agent deletes its rows (EC-14);
  - `applyOwnerChange` does not change `agents.version` / `skills.version`;
  - a duplicate (agent, path) is rejected;
  - cross-workspace: `applyOwnerChange(wsA, 'agent', agentOfWsB, …)` inserts 0 rows, and `listAll(wsA)` never returns rows of ws B.
  - Verify with `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` and `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run test/project-context-repository.it.test.ts`
- Gotchas: server INSIGHTS 2026-12-02: drizzle wraps pg errors, so the unique-violation code is on `err.cause` (`server/src/platform/db-errors.ts`, `isUniqueViolation`). Server INSIGHTS 2026-11-24 (Colima): use the env vars above for testcontainers. Server INSIGHTS Open question: course branches have their own migration numbers; generate ours from our schema only.

### T4 Guarded clone reader (platform)
- Action: Create `server/src/platform/clone-docs.ts` next to `contained-read.ts` (same realpath rule, `server/src/platform/contained-read.ts:24`). No business rules here (globs/budget live in helpers).
  1. `walkCloneFiles(cloneRoot, { skipDirNames: ['.git','node_modules'] })`: iterative walk returning `{ rel (forward slashes), sizeBytes, mtime }`. It reads metadata only, never file bodies. It never descends into skipped dirs and does not follow symlinked directories. A symlinked file is included only if its realpath is inside the clone, has no skipped segment, and is a regular file (AC-2, EC-8).
  2. `readCloneDoc(cloneRoot, rel, { maxBytes, mode: 'strict' | 'prefix' })` returns `{ ok: true, text, sizeBytes, mtime, truncated } | { ok: false, reason: 'clone_missing'|'not_found'|'outside_repo'|'not_allowed'|'too_large'|'unreadable' }`. Steps:
     - Reject absolute, `..` and NUL in `rel`.
     - `realpath` the target. Check it is inside the clone, then check the target's clone-relative path for `.git`/`node_modules` segments (-> `not_allowed`).
     - Open the realpath target with `fs.open(real, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))`. Where `O_NOFOLLOW` is missing (Windows), `lstat` the target right before the open instead.
     - `fstat` the HANDLE: it must be a regular file (else `not_allowed`). In `strict` mode, size > `maxBytes` -> `too_large` before reading.
     - Read from the handle with a hard cap of `maxBytes + 1` bytes, so a file that grows after `fstat` is still caught (`too_large` in strict mode).
     - Decode with `new TextDecoder('utf-8', { fatal: true })`; a NUL byte -> `unreadable` (EC-16).
     - In `prefix` mode (preview of a big file), keep the first `maxBytes` bytes, cut them back to the last complete UTF-8 character, and set `truncated: true`.
  3. `cloneExists(cloneRoot)`.
- Package / Type: server / backend
- Skills: security, typescript-expert
- Owned paths: `server/src/platform/clone-docs.ts` (new), `server/test/clone-docs.test.ts` (new)
- Covers: AC-2, AC-29, AC-31
- Depends-on: -
- Acceptance: tests on an `mkdtemp` fixture:
  - nested `a/b/specs/x.md` is found;
  - `node_modules/p/docs/q.md` and `.git/docs/r.md` are not found;
  - a symlink `docs/link.md -> ../node_modules/p/docs/q.md` (inside the clone, excluded target) is not listed, and reading it gives `not_allowed`;
  - a symlink to a file outside the clone is not listed, and reading it gives `outside_repo`;
  - a symlink to a directory is not descended;
  - missing -> `not_found`;
  - a 600 KB file -> `too_large` in strict mode without reading the body (spy on the handle read), and `truncated: true` with valid UTF-8 text in prefix mode;
  - invalid UTF-8 and NUL -> `unreadable`;
  - missing root -> `clone_missing`;
  - `../x.md` and `/etc/passwd` -> rejected.
  - Verify with `cd server && pnpm typecheck && pnpm exec vitest run test/clone-docs.test.ts`
- Gotchas: server INSIGHTS 2026-12-02: some fixtures fail on Windows because of `/` vs `\`. Normalise `rel` with `split(sep).join('/')` and build fixture paths with `path.join`. Symlink tests: `it.skipIf(process.platform === 'win32')`. Residual race: see Risks.

### T5 Pure helpers and constants for project context
- Action: Create `src/modules/project-context/constants.ts` (re-export the contract constants, `SKIP_DIR_NAMES = ['.git','node_modules']`, the log prefix) and `helpers.ts` (pure, no I/O):
  - `globToRegExp(glob)`: supports `**`, `*`, `?`, `{a,b}`; throws `Error('unsupported glob syntax: …')` on anything else.
  - `validateRoots(roots)`: compiles all roots, throws with the bad root named.
  - `matchesRoots(rel, roots)`: requires a `.md` extension (case-insensitive) even when a custom glob is broader.
  - `isExcludedPath(rel)`: any segment `.git` or `node_modules`, or a `..` segment.
  - `classifyDoc(rel, roots) -> { type, root } | null` (AC-4, AC-5): a root's anchors are its literal and brace-set segments (default root -> `specs`, `docs`, `insights`; `adr/**/*.md` -> `adr`). Among the configured roots that match `rel`, pick the one whose anchor matches the DEEPEST directory segment of `rel` (nearest). The anchor name maps `specs`->`spec`, `docs`->`doc`, `insights`->`insight`, any other anchor (custom root) -> `other`. `null` = not a document.
  - `buildDocList(files, roots, cap)`: sort by path, cap 1000, `truncated` (NF-5).
  - `orderAndDedupe(agentAtt, skillAtts)`: paths with origin (AC-25).
  - `applyBudget(candidates, budget)`: stop semantics (AC-30).
  - `countUsedByAgents(attachments, enabledLinks)` -> `Map<path, n>`: distinct agents, direct OR through an enabled linked skill (AC-12).
  - `notInRepo(paths, listed)` (AC-21).
  - `nextOwnerSet(current, listed, paths, detach)` -> `{ add, remove }` (Architecture: editor save semantics).
  - `projectContextLogLine(summary)` -> always counted, including zeros: `project context: 2 attached, 1 skipped (1234 tokens)`, `project context: 0 attached, 0 skipped (0 tokens)`. An optional suffix carries a reason, e.g. ` - resolve failed: <msg>` or ` - not resolved: run failed before agent start` (AC-33).
- Package / Type: server / backend
- Skills: typescript-expert, onion-architecture
- Owned paths: `server/src/modules/project-context/constants.ts` (new), `server/src/modules/project-context/helpers.ts` (new), `server/test/project-context-helpers.test.ts` (new)
- Covers: AC-1, AC-4, AC-5, AC-12, AC-17, AC-19, AC-21, AC-25, AC-30, AC-33
- Depends-on: T1
- Acceptance: tests:
  - The default glob matches `a/b/specs/x.md`, `docs/y.md`, `insights/z.md` and not `src/readme.md` or `docs/y.txt`.
  - A custom root `**/*` still matches only `.md` files.
  - `globToRegExp('docs/[ab].md')` throws.
  - Custom root `adr/**/*.md` gives type `other`; with roots `[default, 'adr/**/*.md']`, `adr/docs/x.md` is `doc` (deepest anchor `docs`) and `docs/adr/x.md` is `other` (deepest anchor `adr`); `docs/specs/x.md` is `spec`.
  - 1,001 files give 1,000 sorted + `truncated: true`.
  - Dedupe keeps the first origin (agent over skill).
  - The budget skips the first doc that would pass 16,000 and all later ones.
  - Used-by: agent A direct + agent B via enabled skill = 2; a disabled skill is not counted; the same agent twice = 1.
  - `nextOwnerSet` keeps a not-listed attached path unless it is in `detach`.
  - The log line has zero counts when empty.
  - Verify with `cd server && pnpm typecheck && pnpm exec vitest run test/project-context-helpers.test.ts`
- Gotchas: keep helpers free of `Container`/fs (onion ring 1).

### T6 ProjectContextService (+ search-roots config)
- Action:
  - **Config.** Add `projectContextRoots: string[] | null` to `AppConfig` from env `PROJECT_CONTEXT_ROOTS` as a JSON array string, e.g. `PROJECT_CONTEXT_ROOTS='["**/{specs,docs,insights}/**/*.md","adr/**/*.md"]'`. A JSON array cannot clash with commas inside brace globs. Parse it in `src/platform/config.ts` with zod (`z.array(z.string().min(1)).min(1)`). Invalid JSON or a wrong shape fails `loadConfig` with a clear message. Unset -> `null` -> the service uses `DEFAULT_PROJECT_CONTEXT_ROOTS` (one server-level setting, no UI, D4). The service runs `validateRoots` once and throws `ConfigError` naming the bad glob.
  - **Service.** Create `src/modules/project-context/service.ts`, `constructor(private container: Container, repo = new ProjectContextRepository(container.db))`. Every method first loads the repo/owner scoped by `ws` and throws `NotFoundError` when it is missing (cross-workspace = not found).
  - `listDocs(ws, repoId)`:
    - no `clonePath` or a missing dir -> `{ status: 'not_cloned', roots, truncated: false, docs: [] }` (AC-6);
    - otherwise walk (metadata), keep files with `classifyDoc` != null and not excluded, cap;
    - read each file <= 512 KB in strict mode and count `container.tokenizer.count(text)` with `tokens_estimated: false` (AC-22);
    - files over 512 KB or unreadable are not tokenized: `tokens = ceil(size_bytes/4)`, `tokens_estimated: true`;
    - fill `type`, `size_bytes`, `updated_at` and `used_by_agents` (AC-1..AC-5, AC-12).
  - `getDocContent(ws, repoId, path)`:
    - membership is checked against the METADATA list (walk + `classifyDoc`, no body reads); an unlisted path -> `undefined` and nothing is read (AC-8, AC-9);
    - a listed path is read in `prefix` mode with `maxBytes = MAX_CHECKOUT_FILE_BYTES` (2 MB, `server/src/platform/contained-read.ts:5`), so a file over 512 KB still previews in full up to 2 MB and beyond that with `truncated: true`;
    - `tokens` = tokenizer count of the returned text.
  - `getAttachments(ws, kind, ownerId, repoId)` -> `AttachmentsView` with `not_in_repo` (AC-20, AC-21).
  - `setAttachments(ws, kind, ownerId, body)`:
    - owner and repo must exist in `ws`;
    - compute `{ add, remove }` with `nextOwnerSet(C, L, paths, detach)`;
    - every path in `add` must be listed and <= 512 KB, else `ValidationError` (AC-19, NF-4); detaching is always allowed;
    - apply in one transaction;
    - never call agents/skills update (AC-17, AC-18).
  - `getAttachedTo(ws, repoId, path)` -> `DocAttachedTo`.
  - `setDocAttachment(ws, repoId, body)`: per-path toggle, same validation on attach, returns `DocAttachedTo` (AC-13).
  - `resolveForAgent(ws, agentId, repo: { id; clonePath }): Promise<ResolvedProjectDoc[]>` (AC-25, AC-29..AC-31, AC-39, NF-6):
    - the agent comes from `container.agentsRepo.getById(ws, agentId)` (`server/src/modules/agents/repository.ts:65`), `NotFoundError` if missing;
    - linked skills come from `container.agentsRepo.linkedSkills(agentId)` (`:192`), keeping only `enabled && skill.workspaceId === ws`;
    - order/dedupe with the helpers, then the per-path checks in the Architecture order using `readCloneDoc` (strict, 512 KB);
    - tokens via `container.tokenizer`, budget via `applyBudget`;
    - origin names come from the agent and skill rows;
    - it reads only the working tree and never calls the git port, an LLM or the network;
    - `text` = raw document text (renderer-independent for reuse).
  - `resolveForAgentRepo(ws, agentId, repoId)` loads the repo scoped by `ws` first. This is the AC-39 service API for other features; there is no HTTP endpoint for it.
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert, security
- Owned paths: `server/src/platform/config.ts`, `server/src/modules/project-context/service.ts` (new), `server/test/project-context-service.test.ts` (new)
- Covers: AC-1, AC-2, AC-3, AC-5, AC-6, AC-8, AC-9, AC-12, AC-13, AC-17, AC-18, AC-19, AC-20, AC-21, AC-22, AC-25, AC-29, AC-30, AC-31, AC-39
- Depends-on: T3, T4, T5
- Acceptance: unit tests with a fake repository object and a real `mkdtemp` clone fixture (spec Verification hints):
  - **List:** returns exactly the 3 expected docs with `tokens === tokenizer.count(text)` and `tokens_estimated: false`; a 600 KB doc is listed with `tokens_estimated: true`.
  - **Config:** `loadConfig({ PROJECT_CONTEXT_ROOTS: '["adr/**/*.md"]' })` switches roots; `'adr/**'` (not JSON) throws; a brace glob with a comma survives parsing. No clone -> `not_cloned`.
  - **Preview:** `getDocContent` for `../../.env`, `.env` and an unlisted `src/readme.md` -> `undefined`, with `readCloneDoc` and the tokenizer never called (spies); a 3 MB listed doc returns `truncated: true`.
  - **Editor save:** `setAttachments` with an unlisted new path -> `ValidationError`; a not-listed attached path is kept when it is not in `detach` and removed when it is; a fake agents `update` spy is never called.
  - **Cross-workspace:** owner, repo or agent of another workspace -> `NotFoundError` on list/set/toggle/resolve; a linked skill of another workspace is ignored.
  - **Resolve (no review/LLM):** order agent -> skill1 -> skill2; dedupe; disabled skill ignored; `not_found` for a path absent from this clone; `clone_missing` when `clonePath` is null; `too_large`; `over_budget`; `outside_repo` symlink; `container.git` never touched (EC-12: the run reads the synced working tree, not the PR).
  - **Timing:** one check, a 500-file / ~5 MB fixture lists in < 2 s (`it.skipIf(process.env.CI)`).
  - Verify with `cd server && pnpm typecheck && pnpm exec vitest run test/project-context-service.test.ts test/intent-service.test.ts test/run-executor-intent.test.ts`
- Gotchas: `AppConfig` is built by `loadConfig` in tests (`server/test/blast-routes.test.ts:6`). `grep externalFetchEnabled` shows only `test/intent-service.test.ts` and `test/run-executor-intent.test.ts` may build a config literal, so the field is `string[] | null` and the service treats `undefined` like `null`. The services stay free of `process.env`; only `config.ts` reads env.

### T7 Routes + registration + API docs
- Action: Create `src/modules/project-context/routes.ts` exactly per the frozen API table in "Affected modules & contracts" (thin: `getContext` + one service call; Zod schemas from the contract; `NotFoundError` on `undefined`). No create/edit/delete route for document files (AC-14), and no route that returns resolved documents (AC-39 is a service API). Register in `src/modules/index.ts` (static import + entry, `server/src/modules/index.ts:29`). Add the routes, the `PROJECT_CONTEXT_ROOTS` JSON format and the supported glob syntax to `server/README.md`.
- Package / Type: server / backend
- Skills: fastify-best-practices, onion-architecture, zod
- Owned paths: `server/src/modules/project-context/routes.ts` (new), `server/src/modules/index.ts`, `server/README.md`, `server/test/project-context-routes.test.ts` (new), `server/test/project-context.it.test.ts` (new)
- Covers: AC-8, AC-9, AC-13, AC-14, AC-17, AC-18, AC-19
- Depends-on: T6
- Acceptance:
  - **No-DB route test** (pattern `server/test/blast-routes.test.ts`): `GET /repos/not-a-uuid/project-context/docs` -> 422; `PUT /agents/<uuid>/project-context` with `paths: [1]` -> 422 (proves registration + validation). `app.printRoutes()` contains exactly the 8 frozen paths/methods and no POST/DELETE under `project-context`.
  - **It-test** (real Postgres, seeded workspace, fixture clone dir set as `repos.clone_path`):
    - list returns docs;
    - `doc?path=../../.env` -> 404;
    - attach from `PUT /repos/:id/project-context/attachments`, then `GET /agents/:id/project-context?repoId=` shows the same path (AC-13);
    - both surfaces on one owner: page toggles path A on, then an editor PUT with `paths: [B]` and the repo-visible list `{A,B}` leaves exactly `{B}`, while a third attached path C that is not in the list is kept;
    - PUT with an unlisted new path -> 422 `validation_error` (`server/src/platform/errors.ts:27`);
    - agent `version` unchanged after PUT;
    - an agent of another workspace -> 404.
  - Verify with `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` and the Colima-env `pnpm exec vitest run test/project-context.it.test.ts`
- Gotchas: onion skill: no `container.db` in routes. The default 1 MB `bodyLimit` (`server/src/app.ts:50`) fits 1,000 paths x 1,024 chars only just; set a route `bodyLimit` of 2 MB on the two PUT owner routes (server INSIGHTS 2026-12-02 body-limit entry). `IdParams` requires a uuid (`server/src/modules/_shared/schemas.ts:11`).

### T8 Run executor: resolve, inject, log, trace
- Action: In `src/modules/reviews/run-executor.ts`:
  - **Injectable resolver.** Add an optional 4th constructor param `projectContext: Pick<ProjectContextService, 'resolveForAgent'> = new ProjectContextService(container)`. Callers that pass 3 args keep working.
  - **Resolve first.** In `runOneAgent`, resolve FIRST inside the `try`, before the provider resolution (`run-executor.ts:163`), so every agent-level terminal path (done / failed / cancelled) already has the line in its buffer. Declare `let resolved: ResolvedProjectDoc[] = []` before the `try`. The private `resolveProjectContext(workspaceId, agent, repo, runLog)` is best-effort: on throw it returns `[]` with a failure note. It is NOT gated by `repoIntelOn` (EC-18).
  - **Live Log.** Write exactly ONE line per run: `projectContextLogLine(summary)` (with the failure suffix when it threw) (AC-33). In `failAll` (diff-load failure, before any agent starts) write one fanned-out line `project context: 0 attached, 0 skipped (0 tokens) - not resolved: run failed before agent start`.
  - **Inject.** Pass `...(attached.length > 0 ? { projectDocs: attached.map(d => ({ path: d.path, text: d.text ?? '' })) } : {})` (AC-26, AC-32). Only this path injects; trace `source` stays `'local'`.
  - **Trace fields.** Centralise the trace fields in one private `projectTraceFields(resolved)` -> `{ specs_read: attached paths in prompt order, project_context: resolved.map(d => d.status === 'attached' ? { ...d, text: renderProjectDoc(d.path, d.text ?? '') } : d) }`. Each stored text is the EXACT block from the same reviewer-core renderer used in the prompt (AC-35, AC-36). Use it in the success trace (`:272`) AND in `traceFromBuffer` (new optional `resolved` arg) for failed and cancelled runs (AC-34, AC-37).
  - **Old fixtures.** Update the two existing executor tests to inject a stub resolver returning `[]` instead of relying on the missing-DB fallback.
  - **Scope test.** Add `server/test/project-context-scope.test.ts`, a static check: under `server/src` and `mcp-server/src`, only `modules/reviews/run-executor.ts` and `modules/project-context/*` mention `ProjectContextService` / `projectDocs` / `resolveForAgent`, and `run-executor.ts` writes only `source: 'local'` (CI and MCP are non-goals).
- Package / Type: server / backend
- Skills: onion-architecture, typescript-expert
- Owned paths: `server/src/modules/reviews/run-executor.ts`, `server/test/run-executor-project-context.test.ts` (new), `server/test/project-context-scope.test.ts` (new), `server/test/run-executor-skills.test.ts`, `server/test/run-executor-intent.test.ts`
- Covers: AC-25, AC-26, AC-28, AC-32, AC-33, AC-34, AC-35, AC-36, AC-37
- Depends-on: T2, T6
- Acceptance: new unit test in the style of `server/test/run-executor-skills.test.ts` (mock `reviewPullRequest` to capture input; stub resolver injected):
  - With 2 attached + 1 skipped: `captured[0].projectDocs` has the 2 paths in order; the log has exactly one line starting `project context:` = `project context: 2 attached, 1 skipped (N tokens)`; the saved trace has `specs_read` = the 2 paths and `project_context` of length 3, and each attached `text` equals `renderProjectDoc(path, raw)` (including a doc whose raw text contains `</untrusted>`).
  - With none: `'projectDocs' in captured[0] === false` and the log has `project context: 0 attached, 0 skipped (0 tokens)`.
  - The resolver throws: exactly one `project context:` line with the failure suffix, and the run continues.
  - `repoIntel: false` still injects.
  - Failure: `reviewPullRequest` throws a plain Error -> the saved failure trace has `specs_read` and `project_context`.
  - Cancel: the mock throws `RunCancelledError` after resolution -> the cancelled trace has the same fields.
  - The provider throws -> the log still has one `project context:` line.
  - `container.llm` is called once and `reviewPullRequest` once (AC-28).
  - The scope test is green. The existing executor tests pass with their new stub.
  - Verify with `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`
- Gotchas: server INSIGHTS 2026-12-02: a freshly polled PR has no `pr_files` until `GET /pulls/:id` runs (matters for the AC-40 demo, not this code). Keep the trace field optional so old traces still parse. `ReviewRunExecutor` is constructed elsewhere with 3 args (reviews service); do not touch that file.

### T9 Client hooks for project context
- Action: Create `client/src/lib/hooks/project-context.ts` and export it from `src/lib/hooks/index.ts`. URLs exactly per the frozen API table.
  - Queries:
    - `useProjectDocs(repoId)`, key `["project-docs", repoId]`
    - `useProjectDocContent(repoId, path)`, key `["project-doc", repoId, path]` (enabled when both are set)
    - `useOwnerAttachments(kind, ownerId, repoId)`, key `["project-context-attachments", kind, ownerId, repoId]`
    - `useDocAttachedTo(repoId, path)`, key `["project-doc-attached-to", repoId, path]`
  - Mutations:
    - `useSaveOwnerAttachments(kind, ownerId)` (PUT `{ repo_id, paths, detach }`)
    - `useToggleDocAttachment(repoId)` (PUT per-path toggle)
  - Both mutations invalidate `["project-context-attachments"]`, `["project-doc-attached-to"]` and `["project-docs"]` by prefix, so a change on the page shows in the agent tab and the skill section and updates "used by" (AC-13).
  - Only `src/lib/api.ts` does HTTP.
- Package / Type: client / ui
- Skills: react-best-practices, typescript-expert
- Owned paths: `client/src/lib/hooks/project-context.ts` (new), `client/src/lib/hooks/index.ts`, `client/src/lib/hooks/project-context.test.tsx` (new)
- Covers: AC-13, AC-17
- Depends-on: T1
- Acceptance: hook tests with mocked fetch (pattern `client/src/lib/hooks/skills.test.tsx`): correct URLs and bodies (`repo_id`, `paths`, `detach`, no text); after `useToggleDocAttachment` succeeds, an active `useOwnerAttachments` query refetches. Verify with `cd client && pnpm typecheck && pnpm test -- src/lib/hooks/project-context.test.tsx`
- Gotchas: client INSIGHTS 2026-12-02: React Query keeps old `data` on refetch error, so consumers must check `isError` too.

### T10 Shared picker + preview components and new context copy
- Action:
  - **DocPreview.** Create `client/src/components/doc-preview/` (`DocPreview`): read-only render of doc text through the `@devdigest/ui` `Markdown` primitive (`client/src/vendor/ui/primitives/Markdown.tsx:29`). That primitive renders no raw HTML, shows images as inert text so no remote resource is loaded (`Markdown.tsx:21-27`), and keeps links click-only with `rel="noopener noreferrer nofollow"`. DocPreview also has a plain-text toggle, loading/error states, a "truncated" notice when `truncated`, and a focusable region (`tabIndex=0`) with a localized `aria-label` that includes the path.
  - **ProjectDocsPicker.** Create `client/src/components/project-docs-picker/` (`ProjectDocsPicker` props `{ ownerKind, ownerId }` + `helpers.ts` + `constants.ts` + `styles.ts`):
    - It shows the active sidebar repo (`useActiveRepo`, `client/src/lib/repo-context.tsx:60`) and its name (AC-20). The draft state lives in an inner component keyed by `repoId`, so a repo switch resets the draft and a save always sends the repo it was loaded for.
    - Each row has: a `Checkbox` whose label includes the path, the path, a type badge, tokens (shown as `~N tokens (estimate)` when `tokens_estimated`), and a separate native `<button>` "Preview <path>" (keyboard-operable with Enter/Space; NF-7). Search filters by path, case-insensitive substring.
    - Attached paths that are not listed get a localized "not in this repo" badge and a Detach button, which adds them to `detach` (AC-21).
    - Docs over `PROJECT_DOC_MAX_BYTES` that are not attached have a disabled checkbox and a "too large" note. If such a doc is already attached, it can still be unchecked (NF-4).
    - Save calls `useSaveOwnerAttachments` with `{ repo_id, paths: checked ∩ listed, detach }`.
    - The footer shows `{count} selected · {tokens} tokens total` (AC-23), plus a warning when the total > `PROJECT_CONTEXT_BUDGET_TOKENS` (AC-24). The total counts estimates too, and the footer says "includes estimates" when any are included.
    - Empty states: no active repo ("pick a repository"), `not_cloned` (AC-6), no match naming `roots` (AC-7). Plus a truncated-list notice (NF-5).
    - Pure logic lives in `helpers.ts`: `filterDocs`, `selectionTotals`, `isOverBudget`, `mergeRows(docs, view)`, `buildSaveBody(...)`.
  - **context.json.** Rewrite `client/messages/en/context.json`: remove `chunks`, `reindex`, `resync`, `mode.edit`, `editor.*` and the `.devdigest/specs/` empty text; add `picker.*` and `preview.*` keys (NF-8).
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library, security
- Owned paths: `client/src/components/doc-preview/` (new: `DocPreview.tsx`, `index.ts`, `DocPreview.test.tsx`), `client/src/components/project-docs-picker/` (new: `ProjectDocsPicker.tsx`, `index.ts`, `helpers.ts`, `helpers.test.ts`, `constants.ts`, `styles.ts`, `ProjectDocsPicker.test.tsx`), `client/messages/en/context.json`
- Covers: AC-6, AC-7, AC-15, AC-16, AC-20, AC-21, AC-23, AC-24
- Depends-on: T9
- Acceptance: component tests (fetch mocked, intl helper, `fireEvent`):
  - search `SPEC` filters to matching paths;
  - checking two docs shows `2 selected` and `"<sum> tokens total"`; > 16,000 shows the budget warning;
  - an attached path missing from the list shows "not in this repo"; Detach + Save sends it in `detach`, and an unrelated not-listed path is in neither array;
  - switching the active repo resets a dirty draft;
  - focusing the "Preview <path>" button and pressing Enter shows the preview;
  - `not_cloned` and no-match empty states render, and the latter shows the roots;
  - a too-large unattached doc's checkbox is disabled, and an attached one can be unchecked;
  - an estimate shows `~` and "(estimate)";
  - the text never contains `chunks`, `Re-index`, `Resync`, `.devdigest/specs/` or an edit button;
  - `DocPreview` renders `<script>` text inertly (no script element), and `![x](https://evil/x.png)` renders no `<img>`.
  - `helpers.test.ts` covers all helpers.
  - Verify with `cd client && pnpm typecheck && pnpm test -- src/components/project-docs-picker src/components/doc-preview`
- Gotchas:
  - client INSIGHTS 2026-12-02: `Toggle` has no aria-label and kit `Modal`/`Drawer` ignore Esc. Use an inline preview pane, not a modal (NF-7).
  - The `Checkbox` kit renders `role="checkbox"` inside a `<label>` (`client/src/vendor/ui/kit/Checkbox.tsx`).
  - client INSIGHTS: `.dd-md` typography lives in globals.css.
  - client INSIGHTS: no `@testing-library/user-event`; use `fireEvent.keyDown`/`click`.
  - Do not add new keys to other namespaces here.

### T11 Project Context page + sidebar entry
- Action:
  - Create `client/src/app/repos/[repoId]/project-context/page.tsx` (thin: params -> `<ProjectContextView repoId />`) and `_components/ProjectContextView/` with two private children.
  - `_components/DocTable/` has path, type, tokens (estimate marked), "used by N agents" from `used_by_agents`, and search. Each row's select control is a native `<button>` with a localized label that includes the path.
  - `_components/AttachedToPanel/` opens when a doc is selected. It holds `DocPreview` + `Tabs` Agents / Skills; each tab is a checkbox list from `useAgents()` / `useSkills()`, checked from `useDocAttachedTo`. Toggling one box calls the per-path `useToggleDocAttachment` (D1). Attaching a too-large doc is disabled; detaching is always allowed.
  - Show the repo name, the `not_cloned` / no-match (roots) empty states and the truncated notice. No edit/create/rename/delete control.
  - Add the nav item `{ key: "context", label: "Project Context", icon: "FileText", href: "/repos/:repoId/project-context" }` to `client/src/vendor/ui/nav.ts` (app config, may change). The sidebar renders `item.label` from this config for every item (`client/src/vendor/ui/shell/NavItem.tsx:54`, a vendor primitive). The localized label already exists as `shell.nav.context` (`client/messages/en/shell.json`) and is used by the command palette (`client/src/components/app-shell/hooks/useShellCommands.ts:24`). `activeKeyFor` already maps `/context` (`client/src/components/app-shell/helpers.ts:30`).
  - Add `page.*` keys to `client/messages/en/context.json` (after T10's rewrite).
- Package / Type: client / ui
- Skills: frontend-architecture, next-best-practices, react-best-practices, react-testing-library
- Owned paths: `client/src/app/repos/[repoId]/project-context/` (new: `page.tsx`, `_components/ProjectContextView/**` incl. tests), `client/src/vendor/ui/nav.ts`, `client/messages/en/context.json`
- Covers: AC-6, AC-7, AC-10, AC-11, AC-12, AC-13, AC-14, AC-20, AC-23
- Depends-on: T10
- Acceptance: `ProjectContextView.test.tsx`:
  - it lists docs with path/type/tokens and "used by 2 agents";
  - search filters case-insensitively;
  - selecting a doc by keyboard (focus its button, Enter) shows the preview text and the Attached to panel with Agents and Skills tabs;
  - clicking an agent checkbox sends one `PUT /repos/:id/project-context/attachments` with `{ path, owner_kind: "agent", owner_id, attached: true }`;
  - no button named edit/create/rename/delete exists;
  - empty states for `not_cloned` and no match render;
  - there is no `chunks`/`Re-index` text;
  - the command palette has "Go to Project Context".
  - Verify with `cd client && pnpm typecheck && pnpm test -- src/app/repos/\[repoId\]/project-context`, then open `http://localhost:3000/repos/<id>/project-context` in `pnpm dev` once (extensionAlias check).
- Gotchas: frontend-architecture: `page.tsx` must stay thin. Client INSIGHTS: `next dev` 500 "Jest worker…" means restart the dev server, not a bug. Repo-scoped page pattern: `useRepoNotFound` (`client/src/lib/repo-context.tsx:71`), as in `ConventionsView.tsx:14`.

### T12 Agent editor Context tab
- Action: Add `{ key: "context", labelKey: "editor.tabs.context", icon: "FileText" }` to `TABS` in `AgentEditor/constants.ts` (widen the `key` union). `resolveEditorTab` picks it up (`AgentEditor/helpers.ts`). Render `<ContextTab key={agent.id} agentId={agent.id} />` in `AgentEditor.tsx` for `tab === "context"`. Create `_components/ContextTab/` (thin wrapper: heading + `ProjectDocsPicker ownerKind="agent"`). Add `editor.tabs.context` and `editor.context.*` to `client/messages/en/agents.json`.
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx`, `client/src/app/agents/[id]/_components/AgentEditor/constants.ts`, `client/src/app/agents/[id]/_components/AgentEditor/_components/ContextTab/` (new: `ContextTab.tsx`, `index.ts`, `ContextTab.test.tsx`), `client/messages/en/agents.json`
- Covers: AC-15, AC-17, AC-20, AC-21
- Depends-on: T10
- Acceptance: `ContextTab.test.tsx`: with `?tab=context` the picker renders the active repo's docs and name; check + Save sends `PUT /agents/:id/project-context` with `{ repo_id, paths, detach }`; an attached path not in the active repo shows "not in this repo". Existing AgentEditor/SkillsTab tests stay green. Verify with `cd client && pnpm typecheck && pnpm test -- src/app/agents`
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
- Action:
  - **Config row.** In `TraceBody.tsx`, the Config "Specs read" row (`TraceBody.tsx:49-61`) shows one chip per attached doc (path + tokens) when `trace.project_context` exists, else falls back to `specs_read` / "none". Each chip is a native `<button>` with a localized label that includes the path; activating it opens that doc's full stored text.
  - **Prompt Assembly.** Replace the plain `specs` PromptBlock (`TraceBody.tsx:96-98`) with a new `_components/ProjectContextTrace/`. It has the label "Project context attached specs", the total tokens of attached docs, and one row per resolved doc with path, type, origin name, tokens, status and the localized skip reason. Each attached row has an expand `<button>` that shows the full stored text in a `<pre>`. The text is the exact rendered block, shown as plain text, so no Markdown and no resource loading.
  - **Older traces.** If `project_context` is absent but `prompt_assembly.specs` exists, keep the old PromptBlock.
  - **Logic and strings.** Pure logic (`totals`, `chipsFor(trace)`) goes in `ProjectContextTrace/helpers.ts`. Update `runs.json`: `trace.prompt.specs` = "Project context attached specs", and add `trace.projectContext.*` (status, every reason, total, open/close labels).
- Package / Type: client / ui
- Skills: frontend-architecture, react-best-practices, react-testing-library
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.tsx`, `.../TraceBody/TraceBody.test.tsx`, `.../TraceBody/_components/ProjectContextTrace/` (new: `ProjectContextTrace.tsx`, `index.ts`, `helpers.ts`, `helpers.test.ts`, `styles.ts`, `ProjectContextTrace.test.tsx`), `client/messages/en/runs.json`
- Covers: AC-34, AC-35, AC-36, AC-38
- Depends-on: T1
- Acceptance: tests:
  - a trace with 2 attached + 1 skipped (`over_budget`) shows both chips with tokens, the total `= sum`, and the skipped row with its localized reason;
  - pressing Enter on a doc's expand button shows its full text, including a literal `<\/untrusted>` and `<script>` as text;
  - a trace without `project_context` renders as before ("none");
  - the existing `RunTraceDrawer.test.tsx` stays green.
  - Verify with `cd client && pnpm typecheck && pnpm test -- src/app/repos/\[repoId\]/pulls`
- Gotchas: client INSIGHTS Decision 2026-11-24/25: cost/tokens placement in the drawer is graded against the mentor demo. Do not move existing stats.

### T15 AC-40 verification demo (manual, real LLM)
- Action: Run the lab scenario on a repo under review:
  1. Add a doc (for example `docs/architecture.md` with the rule "module api/ does not import db/ directly") on the default branch and resync the repo.
  2. Attach the doc to an agent on its Context tab.
  3. Open a PR that adds `import ... from '../db/...'` in `api/`, and in the same PR change the attached doc's text.
  4. Open the PR page once (`pr_files` backfill), then run the agent.
  5. Check that a finding names the doc path, and that the trace shows the default-branch doc text, not the PR's change (EC-12).
  6. Check the trace (Specs read + Prompt Assembly).
  7. Write down the steps, the PR link, the finding text and the trace screenshot paths.
- Package / Type: e2e (manual) / docs
- Skills: -
- Owned paths: `specs/2026-12-08-project-context/demo.md` (new)
- Covers: AC-40
- Depends-on: T7, T8, T11, T12, T14
- Acceptance: `demo.md` records a run id whose findings contain the doc's repo-relative path, and a trace whose `specs_read` contains it - verify with `curl -s localhost:3001/runs/<runId>/trace | grep -c '<doc path>'` (>= 1; route `server/src/modules/reviews/routes.ts:121`) and the findings list on the PR page.
- Gotchas: server INSIGHTS 2026-12-02: open `GET /pulls/:id` before reviewing a freshly polled PR, or the diff is empty. Server INSIGHTS 2026-11-24: restart `pnpm dev` after editing secrets.

## Parallel groups
`[T1, T2, T3, T4] -> [T5, T9, T14] -> [T6, T10] -> [T7, T8, T11, T12, T13] -> [T15]`

Single-agent order: T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12, T13, T14, T15.
`client/messages/en/context.json` is written by T10 and then T11. They are in different groups (T11 depends on T10), so they never run at the same time.

## Testing strategy
| Package | New / changed tests | Command |
|---|---|---|
| reviewer-core | `test/prompt-baseline.test.ts` (written and green BEFORE the change), `test/prompt-project-docs.test.ts` | `cd reviewer-core && npm run typecheck && npm test` |
| server unit | `test/project-context-contract.test.ts`, `test/clone-docs.test.ts`, `test/project-context-helpers.test.ts`, `test/project-context-service.test.ts`, `test/project-context-routes.test.ts`, `test/run-executor-project-context.test.ts`, `test/project-context-scope.test.ts`; updated `test/run-executor-skills.test.ts`, `test/run-executor-intent.test.ts`; `test/vendor-shared-sync.test.ts` must stay green | `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` |
| server integration | `test/project-context-repository.it.test.ts`, `test/project-context.it.test.ts` (incl. cross-workspace and two-surface edits) | Colima env (server INSIGHTS 2026-11-24) + `pnpm exec vitest run .it.test` |
| client | hooks test, `doc-preview`, `project-docs-picker`, ProjectContextView, ContextTab, ProjectContextSection, ProjectContextTrace, TraceBody | `cd client && pnpm typecheck && pnpm test` |
| e2e | none (seeded e2e stack has no clone with docs); AC-40 is the manual T15 | `cd e2e && npm run typecheck` only if touched |

## Risks & mitigations
- **Residual TOCTOU race (гонка между проверкой и чтением) in the clone reader.** `O_NOFOLLOW` guards only the last path component, and on Windows it is missing (lstat right before open instead). A parent directory swapped for a symlink between `realpath` and `open` could still redirect a read. Accepted: the clone is a read-only mirror written only by our own `git sync` (`server/src/adapters/git/simple-git.ts:213-225`), on the user's own machine. The handle `fstat` + byte cap in T4 limit the impact. No `openat`-style walk.
- **Default-branch checkout invariant (EC-12, D3) is not verified at run time.** The git port has no "current branch" method (`server/src/vendor/shared/adapters.ts:205-228`), and adding one changes a shared port for a check the code already guarantees: `fetchPullHead` only fetches `pull/<n>/head` into a local ref `pr-<n>` and never checks it out (`simple-git.ts:206-211`), and `sync` does `reset --hard origin/<branch>` (`simple-git.ts:224`). The resolver reads the working tree only and never calls the git port (tested in T6). T15 checks it end to end with a PR that edits the attached doc.
- **NF-1 latency with the real tokenizer** (500 docs / 5 MB): js-tiktoken may take ~1 s. Mitigation: read sequentially, skip bodies > 512 KB, one timing check in T6. A cache is out of scope (D5).
- **Concurrent edits** of one owner from the page and the editor: last write wins per path. The editor save is scoped to the repo-visible set, and not-listed paths change only via explicit `detach`. No revision tokens (local-first, single user).
- **Trace size**: storing the full rendered doc text (<= ~16k tokens ≈ 64 KB per run) in `run_traces` jsonb is acceptable; noted for later retention work.
- **Out of scope found while reading:** `useContextFiles` / `useReindexContext` in `client/src/lib/hooks/core.ts:124-138` call an old `/repos/:id/context` API and are unused. Leave them (no UI shows them, AC-23 holds), and remove them in a later cleanup. The sidebar `Sidebar`/`NavItem` vendor primitive renders the English `label` from `nav.ts` for every item; localizing the sidebar as a whole is out of scope.
- **trace.ts allowed drift**: both copies already differ in comments (`server/test/vendor-shared-sync.test.ts:23`). T1 must add the same field to both, or client types miss `project_context`.
- **Custom globs**: only `**`, `*`, `?`, `{a,b}`. Other syntax fails config validation with the bad glob named (T5/T6), documented in `server/README.md` (T7).

## Traceability
| AC | Tasks | Tests |
|---|---|---|
| AC-1 | T5, T6 | project-context-helpers.test.ts (default glob, `.md` only), project-context-service.test.ts (list fixture) |
| AC-2 | T4, T6 | clone-docs.test.ts (node_modules, .git, symlink to excluded target, symlink out), project-context-service.test.ts |
| AC-3 | T1, T6 | project-context-contract.test.ts, project-context-service.test.ts (fields, tokens_estimated) |
| AC-4 | T5 | project-context-helpers.test.ts (classifyDoc nearest matching root) |
| AC-5 | T5, T6 | project-context-helpers.test.ts (custom root), project-context-service.test.ts (PROJECT_CONTEXT_ROOTS JSON) |
| AC-6 | T6, T10, T11 | project-context-service.test.ts (not_cloned), ProjectDocsPicker.test.tsx, ProjectContextView.test.tsx |
| AC-7 | T10, T11 | ProjectDocsPicker.test.tsx, ProjectContextView.test.tsx (roots named) |
| AC-8 | T6, T7 | project-context-service.test.ts (preview, 3 MB truncated), project-context.it.test.ts |
| AC-9 | T6, T7 | project-context-service.test.ts (readCloneDoc not called), project-context.it.test.ts (404) |
| AC-10 | T11 | ProjectContextView.test.tsx (list + search) |
| AC-11 | T11 | ProjectContextView.test.tsx (keyboard preview) |
| AC-12 | T5, T6, T11 | project-context-helpers.test.ts (used-by), ProjectContextView.test.tsx |
| AC-13 | T6, T7, T9, T11 | project-context.it.test.ts (page attach -> agent view, two-surface edit), project-context.test.tsx (invalidation), ProjectContextView.test.tsx (panel tabs, per-path PUT) |
| AC-14 | T7, T11 | project-context-routes.test.ts (no write routes for docs), ProjectContextView.test.tsx (no edit buttons) |
| AC-15 | T10, T12 | ContextTab.test.tsx, ProjectDocsPicker.test.tsx |
| AC-16 | T10, T13 | ProjectContextSection.test.tsx |
| AC-17 | T3, T5, T6, T7, T9, T12, T13 | project-context-repository.it.test.ts (paths only), project-context-helpers.test.ts (nextOwnerSet), project-context.test.tsx (body), ContextTab.test.tsx |
| AC-18 | T3, T6, T7, T13 | project-context-repository.it.test.ts, project-context-service.test.ts (no update call), ProjectContextSection.test.tsx |
| AC-19 | T5, T6, T7 | project-context-service.test.ts (ValidationError), project-context.it.test.ts (422) |
| AC-20 | T6, T10, T11, T12, T13 | ProjectDocsPicker.test.tsx (repo name, draft reset), ProjectContextView.test.tsx, ContextTab.test.tsx |
| AC-21 | T5, T6, T10, T12 | project-context-helpers.test.ts (notInRepo), ProjectDocsPicker.test.tsx (badge + detach) |
| AC-22 | T6 | project-context-service.test.ts (tokens = tokenizer.count, estimate flagged) |
| AC-23 | T10, T11 | ProjectDocsPicker.test.tsx (footer, no old copy), ProjectContextView.test.tsx |
| AC-24 | T10 | ProjectDocsPicker.test.tsx (budget warning) |
| AC-25 | T5, T6, T8 | project-context-helpers.test.ts (dedupe), project-context-service.test.ts (order, workspace), run-executor-project-context.test.ts |
| AC-26 | T2, T8 | prompt-project-docs.test.ts (path labels), run-executor-project-context.test.ts |
| AC-27 | T2 | prompt-project-docs.test.ts (guard present) |
| AC-28 | T2, T8 | prompt-project-docs.test.ts (call count), run-executor-project-context.test.ts |
| AC-29 | T4, T6 | clone-docs.test.ts (reasons), project-context-service.test.ts (not_found, clone_missing, outside_repo) |
| AC-30 | T5, T6 | project-context-helpers.test.ts (applyBudget), project-context-service.test.ts |
| AC-31 | T4, T6 | clone-docs.test.ts (too_large), project-context-service.test.ts |
| AC-32 | T2, T8 | prompt-baseline.test.ts + prompt-project-docs.test.ts (byte-equal baseline), run-executor-project-context.test.ts (no projectDocs) |
| AC-33 | T5, T8 | project-context-helpers.test.ts (log line, zeros), run-executor-project-context.test.ts (one line on done/failed/cancel/resolver error) |
| AC-34 | T1, T8, T14 | project-context-contract.test.ts, run-executor-project-context.test.ts, ProjectContextTrace.test.tsx |
| AC-35 | T1, T8, T14 | run-executor-project-context.test.ts (specs_read order, also failed/cancelled), TraceBody.test.tsx |
| AC-36 | T8, T14 | run-executor-project-context.test.ts (text = renderProjectDoc output), ProjectContextTrace.test.tsx (full text) |
| AC-37 | T8 | run-executor-project-context.test.ts (failure + cancel traces) |
| AC-38 | T14 | ProjectContextTrace.test.tsx (per-doc + total tokens) |
| AC-39 | T1, T6 | project-context-service.test.ts (resolveForAgent / resolveForAgentRepo without review, cross-workspace) |
| AC-40 | T2, T15 | prompt-project-docs.test.ts (cite rule present only with docs), manual demo recorded in demo.md |

## Red-flags check
- DAG ok: every `Depends-on` points to an earlier group (T1-T4 none; T5->T1; T9->T1; T14->T1; T6->T3,T4,T5; T10->T9; T7->T6; T8->T2,T6; T11/T12/T13->T10; T15->T7,T8,T11,T12,T14).
- Owned paths disjoint inside every group:
  - G1: contracts / reviewer-core / db+repository / platform clone-docs.
  - G2: helpers+constants / client hooks / TraceBody+runs.json.
  - G3: service+config / client components+context.json.
  - G4: routes+index+README / run-executor + its three test files / project-context page+nav+context.json / AgentEditor+agents.json / SkillEditor+skills.json.
  - `context.json` is in G3 (T10) and G4 (T11) only, in sequence.
- Every AC covered: 40/40 (Traceability table).
- Do-not-touch respected: migrations only through `pnpm db:generate` (T3); no lock file change (no new dependency); `.env` and `server/clones/` not touched. The shared contract is changed in both copies inside one task (T1) with `vendor-shared-sync.test.ts` in its acceptance.
- No vague acceptance: every task names a test file and a command.

## Cross-model review
Reviewer: `openai/gpt-6.2-sol` (`specs/2026-12-08-project-context/cross-model-review.md`, verdict "ship after fixes"). Applied with the coordinator's rules: the spec is unchanged and wins; stay pragmatic for a local-first course app.

Accepted:
- **Clone reader:** checks on the resolved target (excluded segments, regular file), open with `O_NOFOLLOW` where Node has it (otherwise lstat right before the open), handle `fstat`, byte cap enforced during the read. Preview membership is checked from the metadata list without reading bodies. The residual race is recorded in Risks. (T4, T6)
- **Roots and doc type:** `.md` enforced even for broad custom globs; unsupported glob syntax fails loudly; doc type comes from the nearest MATCHING configured root; `PROJECT_CONTEXT_ROOTS` is a JSON array, so brace globs with commas survive. (T5, T6, T7)
- **Token estimates:** a byte estimate is flagged as `tokens_estimated: true` in the contract and shown as "~N (estimate)" in the UI (coordinator answer). Previewing a file over 512 KB is allowed up to 2 MB, and beyond that with `truncated: true`. New attachments of oversized docs are disabled in both UIs; detaching is allowed. (T1, T6, T10, T11)
- **Attachments:** replace-all is kept but scoped to the repo-visible set; not-listed paths change only via an explicit `detach`. The page uses a per-path toggle. The `paths` cap is now 1,000 (= list cap), so the editor always round-trips. The draft is bound to its repo. A two-surface test is in T7. No revision tokens. (T1, T5, T6, T7, T9, T10)
- **Workspace scoping:** same-workspace enforcement via insert-select from the owner row plus service checks, with cross-workspace tests. AC-39 is a service API; the HTTP endpoint with document text was removed. (T3, T6, T7)
- **Prompt and trace rendering:** escaping is scoped to project docs (`renderProjectDoc`), and `wrapUntrusted`/`INJECTION_GUARD` are unchanged. A byte-identical baseline test is written before the change. The trace stores the exact rendered block from the same renderer. (T2, T8)
- **Live Log and terminal paths:** exactly one counted Live Log line (zeros included) on every terminal path, including cancel, resolver error, provider error and pre-work failure. Trace fields are centralised for done/failed/cancelled. The old fixtures now inject a stub resolver. (T5, T8)
- **Viewers:** no remote resource loading (Markdown primitive keeps images inert; the trace uses `<pre>`), keyboard-operable row buttons, localized labels. The nav label is localized in the command palette via the existing `shell.nav.context`. (T10, T11, T14)
- **Cite rule:** a trusted cite rule is added only when project context is present; AC-32 is unaffected. (T2)
- **Old traces:** an old `RunTrace` without `project_context` must parse (wording fixed). (T1)
- **Frozen API:** the API surface is frozen in this plan for parallel client/server work. (T7, T9)
- **CI/MCP scope:** an explicit scope test makes sure only the review run path injects context (CI/MCP are non-goals). (T8)

Skipped and why:
- **p95 / NF-2 benchmark suites:** one timing check in T6 is enough for a local course app (coordinator rule).
- **Run-time verification of the default-branch checkout through the git port:** the port has no branch query, and adding one changes a shared port for a guarantee the adapter code already gives. It is recorded in Risks with code locators and checked end to end in T15 instead.
- **Revision-checked replacement / optimistic concurrency:** not needed for a single-user local app (coordinator rule). Last write wins per path.
- **Race-free `openat`-style traversal:** over-engineering for a clone that only our own git sync writes. The residual risk is in Risks.
