# Project Context Folder - Spec
Status: approved (main session, user delegated decisions and approval while away, 2026-12-08; user to review)          Date: 2026-12-08
Source: `docs/lab5/lab5-text.md` step 2 (Project Context Folder); `docs/lab5/lab5-prompts.md`
("Написання специфікації для фічі Project Context" + the answers after it); mentor note in chat
(documents come from the repo under review); `docs/lab5/hw5-text.md` (PR Brief reads attached specs).

## Problem & goals
Reviewer agents only see the diff, skills and repo-intel facts. The team rules written in the
reviewed repo's `specs/`, `docs/` and `insights/` (invariants, ADRs, conventions) never reach the
prompt, so the reviewer cannot cite them. This feature lets the user find those Markdown files and
attach them by hand to agents and skills, so every review prompt carries them.

- G1 The user can find every Markdown document under the configured roots of the repo under review.
- G2 The user can attach documents by hand to an agent (Context tab) or a skill ("Project context to use").
- G3 Each run adds the attached documents to the prompt as untrusted data, with no extra LLM call.
- G4 The user sees the token cost of documents before attaching and the real cost after a run.
- G5 The run trace shows which documents were added (or skipped and why) and their full added text.
- G6 The resolved attached-documents shape is reusable by later features (PR Brief, HW5).

## Non-goals
- Automatic selection of documents by PR content (separate future feature).
- Editing, creating or deleting documents in DevDigest (documents are view-only).
- Embedding, chunking or semantic search of documents (the old "Re-index" / "chunks" UI is not part of this feature).
- A new agent or skill version when attachments change.
- Project context in CI-source runs (`source: 'ci'`) and in MCP tools.
- Documents from the DevDigest repo itself, unless it is the repo under review.
- File types other than `.md`.

## User stories
- US-1 As a reviewer owner I can see all Markdown documents of a repo (path, type, size in tokens) and search them, so that I know what project knowledge exists.
- US-2 As a reviewer owner I can preview a document's full text, so that I attach only relevant ones.
- US-3 As a reviewer owner I can attach and detach documents on an agent's Context tab, so that this agent's reviews use them.
- US-4 As a reviewer owner I can attach and detach documents in a skill's "Project context to use" section, so that every agent using the skill gets them.
- US-5 As a reviewer owner I can, from the Project Context page, attach a document to agents and skills, and see how many agents use it.
- US-6 As a reviewer owner I see per-document and total token counts while I select, so that I know what each review prompt will cost.
- US-7 As a reviewer I see in the run trace which documents were added or skipped, their tokens, and the full added text, so that I can trust and debug the review.
- US-8 As a reviewer I get findings that cite the attached document when the PR breaks a rule written in it.

## Acceptance criteria (EARS)
Discovery (reader)
- AC-1 When a repo's documents are requested, the system shall return every file whose repo-relative path matches the configured search globs (default `**/{specs,docs,insights}/**/*.md`, any depth), read from that repo's clone. (US-1)
- AC-2 The system shall exclude paths inside `.git/` and `node_modules/` and files that resolve (after symlinks) outside the clone. (US-1)
- AC-3 The system shall return for each document: repo-relative path, document type, size in bytes, size in tokens, and last-modified time. (US-1, US-6)
- AC-4 The system shall set the document type from the nearest matching root folder in the path: `spec` for `specs/`, `doc` for `docs/`, `insight` for `insights/`, `other` for a custom root. (US-1)
- AC-5 Where custom search roots are configured, the system shall use them instead of the default glob. (US-1)
- AC-6 If the repo has no clone yet, then the system shall return an empty list with a status that says the repo is not cloned, and the UI shall show an empty state with that reason. (US-1)
- AC-7 If no document matches, then the UI shall show an empty state that names the searched roots. (US-1)
- AC-8 When the user requests one document, the system shall return its full text, only for a path that the reader would list (AC-1, AC-2). (US-2)
- AC-9 If a requested path is not in the reader's list, then the system shall reject the request as not found and read nothing. (US-2)

Project Context page
- AC-10 The Project Context page shall list the active repo's documents with path, type, tokens and a search box that filters by path (case-insensitive substring). (US-1, US-5)
- AC-11 When the user selects a document on the Project Context page, the page shall show its read-only preview. (US-2)
- AC-12 The Project Context page shall show for each document the number of agents that use it, counting agents that attach it directly or through a linked, enabled skill. (US-5)
- AC-13 When the user attaches or detaches a document to an agent or a skill from the Project Context page, the system shall save it and the same change shall appear in that agent's Context tab or skill's section; selecting a document on the page shall open an "Attached to" panel with two tabs, Agents and Skills, each a checkbox list (D1). (US-5)
- AC-14 The page shall offer no edit, create, rename or delete action for documents. (US-2)

Agent Context tab and skill section
- AC-15 The agent editor shall have a Context tab with a list of the active sidebar repo's documents: checkbox, path, type, tokens, search, and preview. (US-3)
- AC-16 The skill editor shall have a "Project context to use" section with the same list, checkbox, search and preview. (US-4)
- AC-17 When the user checks or unchecks a document and saves, the system shall store or remove the attachment as (owner agent or skill, repo-relative path), with no repo id, and shall not store the document text. (US-3, US-4)
- AC-18 When attachments change, the system shall not create a new agent or skill version. (US-3, US-4)
- AC-19 The system shall accept a new attachment only for a path the reader lists for the active repo at save time. (US-3, US-4)
- AC-20 The Project Context page, the agent Context tab and the skill section shall list the documents of the active sidebar repo and show that repo's name; attachments themselves are repo-agnostic (D2). (US-3, US-4, US-5)
- AC-21 While an attached path is not listed by the reader for the active repo, the list shall still show it as attached, marked "not in this repo", with an option to detach. (US-3, US-4)

Token counts
- AC-22 The system shall count document tokens with the same tokenizer the run uses for skills (`cl100k_base`, fallback `ceil(chars / 4)`). (US-6)
- AC-23 While the user selects documents, the list footer shall show the number of selected documents and their sum as "<N> tokens total"; the old Project Context copy ("{count} chunks", edit mode, the `.devdigest/specs/` empty-state text, Re-index/Resync) shall not be shown anywhere. (US-6)
- AC-24 If the selection's total exceeds the project-context budget (NF-3), then the footer shall show a warning that documents past the budget will be skipped at run time. (US-6)

Run
- AC-25 When an agent run starts, the system shall resolve every attached path against the clone of the PR's repo: the agent's direct attachments, then the attachments of its linked and enabled skills in link order, with duplicates by path kept once (first occurrence wins). (US-3, US-4, US-8)
- AC-26 When the run resolves documents, the system shall read each file's text from the repo's clone at that moment and add the documents to the prompt in a `## Project context` section, each inside its own untrusted-data delimiter that names the document's repo-relative path. (US-8)
- AC-27 While the prompt contains a `## Project context` section, the system prompt shall carry the existing injection guard that says text inside untrusted blocks is data, not instructions. (US-8)
- AC-28 The system shall add project context without any extra LLM call (the call count of a run with context equals the call count of the same run without it). (US-8)
- AC-29 If an attached path does not exist in the PR's repo (reason `not_found`), cannot be read, is outside the allowed globs, or resolves outside the clone, then the system shall skip it, continue the run, and record it in the trace with a reason. (US-7)
- AC-30 If adding the next document would pass the per-run budget (NF-3), then the system shall skip that document and record reason `over_budget`. (US-7)
- AC-31 If a document is larger than the per-document limit (NF-4), then the system shall skip it with reason `too_large`. (US-7)
- AC-32 If the agent has no resolved document (none attached, or all skipped), then the prompt shall have no `## Project context` section and shall be identical to today's prompt. (US-8)
- AC-33 When the run starts, the system shall write one Live Log line with the count of added and skipped documents and their total tokens. (US-7)

Trace
- AC-34 When a run completes, the trace shall list every resolved document with path, type, origin (agent or skill name), tokens, status (`attached` or `skipped`) and skip reason. (US-7)
- AC-35 The trace field `specs_read` shall hold the repo-relative paths of the attached (not skipped) documents, in prompt order. (US-7)
- AC-36 The trace shall keep the exact text added for each attached document, and the trace UI (Config "Specs read" and Prompt Assembly "Project context attached specs") shall let the user open each document and read that full text. (US-7)
- AC-37 Where a run failed or was cancelled after documents were resolved, the trace shall still list the resolved documents. (US-7)
- AC-38 The trace UI shall show each document's token count and the total tokens of the Project context section. (US-6, US-7)

Reuse
- AC-39 The system shall expose the resolved documents for (agent, repo) as one shape (see Contracts: `ResolvedProjectDoc`) that other features can call without running a review. (G6)

Verification scenario
- AC-40 When a document with the rule "module api/ does not import db/ directly" is attached to an agent and a PR adds such an import, the review shall contain a finding that names that document's path. (US-8)

## Edge cases
- EC-1 Repo not cloned yet -> AC-6; at run time all documents skipped with reason `clone_missing` -> AC-29.
- EC-2 Attached file deleted or renamed on the default branch, or the path does not exist in another repo the agent reviews -> AC-21 (UI "not in this repo"), AC-29 (run, reason `not_found`).
- EC-3 Huge repo, many matches -> NF-5 (list cap with a "truncated" notice).
- EC-4 Very large single document -> AC-31.
- EC-5 Selection over budget -> AC-24, AC-30.
- EC-6 Same document attached to the agent and to one or more of its skills -> AC-25 (dedupe).
- EC-7 Skill with documents is disabled or unlinked -> AC-25 (its documents are not used).
- EC-8 Symlink inside the clone pointing outside it -> AC-2, AC-29.
- EC-9 Attempt to attach or read a path not in the list (for example `.env`, `../x.md`) -> AC-9, AC-19.
- EC-10 Document text contains an injection ("ignore previous instructions", a closing delimiter) -> AC-26, AC-27, Untrusted inputs.
- EC-11 Attachments change while a run is in progress -> the run uses what it resolved at start (AC-25); accepted: no further handling.
- EC-12 The PR itself edits an attached document -> the run reads the clone's current checkout (default branch as last synced), not the PR version, so a PR author cannot inject text through a doc change (D3) -> AC-26.
- EC-13 Clone not synced for a long time (stale docs) -> accepted: no handling beyond the existing repo refresh; the list shows last-modified time (AC-3).
- EC-14 Agent or skill deleted -> its attachments are removed with it -> AC-17. Repo deleted -> attachments stay (they are repo-agnostic, D2); accepted: no handling.
- EC-15 Empty `.md` file (0 tokens) -> listed and attachable; at run it adds an empty block. accepted: no handling.
- EC-16 Non-UTF-8 or binary content in a `.md` file -> AC-29 (reason `unreadable`).
- EC-17 Two agents running at once on the same PR -> each resolves its own documents (AC-25); accepted: no handling.
- EC-18 Agent with repo-intel turned off -> project context is still added (it is not repo-intel) -> AC-25.

## Inputs & provenance
| Input | Source | When missing |
|---|---|---|
| Document list | Files in the repo clone (`repos.clone_path` via the git port), filtered by search globs | AC-6 empty state `not_cloned`; AC-7 empty state |
| Search globs | Server configuration, default `**/{specs,docs,insights}/**/*.md`; one server-level setting, no UI (D4) | Default glob |
| Document text (preview) | File in the clone, read on request | AC-9 not found |
| Document text (run) | File in the clone, read at run start | AC-29 skip + record |
| Token counts | Container tokenizer (`cl100k_base`, fallback `ceil(chars/4)`) | Fallback heuristic |
| Attachments | New attachment records: owner (agent or skill), repo-relative path, no repo id (D2); owned by the workspace | No `## Project context` section (AC-32) |
| Agent -> skill links | Existing `agent_skills` (order, skill `enabled`) | Only direct attachments used |
| "Used by N agents" | Derived from attachments + `agent_skills` | 0 |
| Active repo | Client sidebar active repo | Context tab shows "pick a repository" |
| Trace documents | Written by the run into the existing `run_traces` document | Older traces: field absent, UI shows "none" |

## Cross-module interactions
```mermaid
sequenceDiagram
  actor U as User
  participant C as Client (Project Context page, Agent Context tab, Skill section, Trace drawer)
  participant P as Project context module (server)
  participant G as Git port (clone read, path guard)
  participant T as Tokenizer
  participant A as Agents / Skills modules
  participant R as Run executor
  participant E as reviewer-core (assemblePrompt)
  U->>C: open list
  C->>P: list documents (repoId)
  P->>G: walk clone, match globs
  P->>T: count tokens per file
  P-->>C: ProjectDoc[] + status
  U->>C: check / uncheck, save
  C->>P: set attachments (owner, paths)
  P->>P: validate paths against list (AC-19)
  Note over R: run starts
  R->>P: resolve(agentId, repoId)
  P->>A: linked + enabled skills (order)
  P->>G: read each file (guarded)
  P->>T: count tokens
  P-->>R: ResolvedProjectDoc[] (attached + skipped)
  R->>E: specs = attached texts (with paths)
  E-->>R: outcome + prompt_assembly.specs
  R->>R: trace.specs_read + trace.project_context
```

Contract shapes (field names and types; new shapes are additive, existing fields keep their meaning):
```
ProjectDocType = 'spec' | 'doc' | 'insight' | 'other'

ProjectDoc {                       // list item
  path: string                     // repo-relative, forward slashes
  type: ProjectDocType
  size_bytes: number
  tokens: number
  updated_at: string | null        // ISO time
  used_by_agents: number           // AC-12
}

ProjectDocList {
  status: 'ok' | 'not_cloned'
  roots: string[]                  // globs used
  truncated: boolean               // NF-5
  docs: ProjectDoc[]
}

ProjectDocContent { path: string; type: ProjectDocType; tokens: number; text: string }

Attachment { owner_kind: 'agent' | 'skill'; owner_id: string; path: string }   // repo-agnostic (D2)
AttachmentsView {                  // per owner, shown against the active repo
  repo_id: string                  // the repo the list was built for (not stored on attachments)
  paths: string[]
  not_in_repo: string[]            // attached but not listed for this repo (AC-21)
}
DocAttachedTo { path: string; agents: {id, name}[]; skills: {id, name}[] }   // AC-13

ResolvedProjectDoc {               // reusable (AC-39, PR Brief)
  path: string
  type: ProjectDocType
  origin: { kind: 'agent' | 'skill'; id: string; name: string }
  status: 'attached' | 'skipped'
  reason: 'not_found' | 'unreadable' | 'not_allowed' | 'outside_repo'
        | 'too_large' | 'over_budget' | 'clone_missing' | null
  tokens: number                   // 0 when skipped
  text: string | null              // null when skipped
}

RunTrace (additive):
  specs_read: string[]                       // existing field: attached paths (AC-35)
  project_context?: ResolvedProjectDoc[]     // NEW optional field (AC-34, AC-36)
  prompt_assembly.specs: string | null       // existing: the whole Project context block
```
Caching: none required; the list is computed from the clone on every request, within NF-1 (D5).

## Non-functional
- NF-1 Listing documents: p95 <= 2 s for a repo with <= 500 matching documents and <= 5 MB of Markdown in total (local machine).
- NF-2 Resolving documents at run start adds <= 500 ms to a run with <= 20 attached documents.
- NF-3 Per-run project-context budget: 16,000 tokens (cl100k_base) total; documents are added in resolve order until the next one would pass the budget (D6).
- NF-4 Per-document limit: 512 KB file size; larger files are listed but marked too large, cannot be attached, and are skipped at run time.
- NF-5 List cap: at most 1,000 documents per repo, sorted by path; beyond that `truncated: true` and the UI shows a notice.
- NF-6 Zero extra LLM calls and zero extra network calls for project context (AC-28).
- NF-7 Accessibility: the document lists, checkboxes, search and preview reach WCAG 2.1 AA (keyboard reachable checkboxes with labels that include the path, visible focus, preview reachable without a mouse).
- NF-8 All UI strings come from the i18n message files; the footer text is "<N> tokens total". The old texts in the client `context.json` ("chunks", edit/save mode, `.devdigest/specs/` empty state, Re-index/Resync) must not be shown (AC-23).

## Untrusted inputs
| Input | Reaches | Guard |
|---|---|---|
| Document text (repo content, any contributor can write it) | Model prompt | Each document in its own untrusted delimiter; closing-delimiter text inside it escaped; injection guard in the system prompt (AC-26, AC-27) |
| Document path (repo-controlled file name) | Model prompt (delimiter label), UI | Path escaped so it cannot break the delimiter attribute; shown as text, never as HTML |
| Document text | UI preview and trace viewer | Rendered read-only with raw HTML and scripts disabled (plain text or safe Markdown); no links auto-followed |
| Path in attach / read requests (client-supplied) | File system | Accepted only if listed by the reader; real path must stay inside the clone; `.git/`, `node_modules/` excluded (AC-2, AC-9, AC-19, AC-29) |

## Decisions
All decided by main session (user delegated), 2026-12-08.
- D1 (was Q1) Project Context page: selecting a document opens an "Attached to" panel with Agents and Skills tabs, each a checkbox list - AC-13.
- D2 (was Q2) Attachments are NOT per repo: an attachment is (agent or skill, repo-relative path). A run resolves each path against the clone of the PR's repo; a path not in that repo is skipped and recorded as `not_found`. Lists show the active sidebar repo; an attached path not in it is shown as "not in this repo" so the user can detach it - AC-17, AC-19..AC-21, AC-25, AC-29.
- D3 (was Q3) The prompt gets the document from the clone's checked-out default branch (as last synced), never the PR head - EC-12.
- D4 (was Q4) Search roots: one server-level setting, no UI - Inputs.
- D5 (was Q5) No cache for the document list - Cross-module.
- D6 (was Q6) Limits: 16,000 tokens (cl100k_base) per run, 512 KB per file, 1,000 documents per list - NF-3..NF-5.

## Open questions
None.

## Traceability
| US | AC |
|---|---|
| US-1 | AC-1..AC-7, AC-10 |
| US-2 | AC-8, AC-9, AC-11, AC-14 |
| US-3 | AC-15, AC-17..AC-21, AC-25 |
| US-4 | AC-16..AC-21, AC-25 |
| US-5 | AC-10, AC-12, AC-13, AC-20 |
| US-6 | AC-3, AC-22..AC-24, AC-38 |
| US-7 | AC-29..AC-31, AC-33..AC-38 |
| US-8 | AC-25..AC-28, AC-32, AC-40 |

| Goal | AC |
|---|---|
| G1 | AC-1..AC-11 |
| G2 | AC-13, AC-15..AC-21 |
| G3 | AC-25..AC-33 |
| G4 | AC-3, AC-22..AC-24, AC-38 |
| G5 | AC-29, AC-34..AC-38 |
| G6 | AC-39 |

## Verification hints
- AC-1..AC-5: route test on a fixture clone with nested `a/b/specs/x.md`, `docs/y.md`, `insights/z.md`, `src/readme.md` (not listed), `node_modules/p/docs/q.md` (not listed), a symlink out of the clone (not listed); custom roots via config.
- AC-6, AC-7: route with a repo without clone -> `status: 'not_cloned'`; UI test for both empty states.
- AC-8, AC-9, AC-19: request `../../.env`, `.env`, an unlisted `.md` -> not found; nothing read (mock git port call count).
- AC-10..AC-16, AC-20, AC-21, AC-23, AC-24: client component tests (search filter, preview, checkbox save, "not in this repo" badge after switching the active repo, footer "tokens total" and no "chunks"/edit/`.devdigest/specs/` text, over-budget warning); e2e: attach from the page and see it in the agent tab.
- AC-12: service test: agent A direct + agent B via enabled skill -> 2; disabled skill -> not counted.
- AC-17, AC-18: after save, attachment rows hold paths only; agent/skill `version` unchanged.
- AC-22, AC-38: token count equals tokenizer `count(text)`; trace UI shows per-doc and total.
- AC-25..AC-32: run-executor unit test with mocks: order and dedupe, `## Project context` present with path labels, injection guard present, LLM call count unchanged, a path absent from the PR's repo skipped with reason `not_found`, budget and size skips, no section when nothing resolves (prompt equal to baseline).
- AC-33: Live Log line in the run's buffer.
- AC-34..AC-37: persisted `run_traces` JSON has `specs_read` and `project_context`; failed run keeps the list; trace drawer opens a document and shows its full text.
- AC-39: service test calling resolve(agent, repo) without a review.
- AC-40: manual demo per the lab: attach the "api/ does not import db/" document, open a violating PR, run the agent, see a finding citing the document path.
