# PR Why + Risk Brief ("PR Brief") - Spec
Status: approved (main session, user delegated decisions and approval while away, 2026-12-08; user to review)          Date: 2026-12-08          Source: `docs/lab5/hw5-text.md` (L05 homework, P1/P2/P3, "Як перевірити"); caller brief 2026-12-08; dependency `specs/2026-12-08-project-context/spec.md` (Project Context Folder; `ResolvedProjectDoc`, AC-25, AC-29, AC-39)

## Problem & goals
A reviewer often opens someone else's PR "cold": they do not know why the change exists, what is risky
in it, or which file to read first. DevDigest already has the pieces (Intent from L03, Smart Diff roles
from L03, Blast Radius from L04) but they are spread over cards and tabs, and nothing names risks or a
reading order. The PR Brief puts them together on the Overview tab and adds two model-written parts.

- G1 One PR Brief block on Overview: summary (what the PR does and why), Risk areas, Review focus, next to the existing Intent and Blast radius cards.
- G2 Risks and review-focus items always point at real files (in the PR, or in the blast map) and take the reviewer straight to the line in Files changed.
- G3 Cheap and predictable: exactly one model call per generation, on precomputed facts only (never diff hunk bodies), inside a fixed input budget measured in tokens.
- G4 Fast re-open: the brief is cached per PR and bound to the head commit SHA; opening the page again never calls the model.
- G5 Honest about gaps: when a fact source (Intent, Blast radius, attached specs, linked issue, description) is missing, the brief still works and says which data was missing.

## Non-goals
- "Prior PRs touching these files" (L04 P3 history) - not part of the brief; `PrBrief.history` stays empty.
- Automatic selection of relevant specs by PR content (Project Context Folder is manual attachment only).
- Re-computing Intent or Blast radius from inside brief generation (would add model calls / indexing). The brief reads what is already stored.
- Sending code (diff hunk bodies, file contents) to the model.
- Posting the brief to GitHub, or using it inside the reviewer agents' runs.
- Automatic background regeneration on new commits (see AC-36).
- workflow-retro and cost report (process artefacts, not product).
- Visual parity with the homework screenshots; a simple list is acceptable.

## User stories
- US-1 As a reviewer I can see a PR Brief block on the PR Overview tab, with a Generate brief button while no brief exists, so that I know a brief can be made.
- US-2 As a reviewer I can generate the brief and see a short summary (what the PR does and why), Risk areas and Review focus, next to Intent and Blast radius, so that I understand the PR before reading code.
- US-3 As a reviewer I can see each risk with a title, a severity and the file(s) it is about, expand it to read the explanation, and jump to its file, so that I know where the danger is.
- US-4 As a reviewer I can see Review focus as an ordered list of `file:line - reason` and click an item to land on that file and line in Files changed, so that I know where to start reading.
- US-5 As a reviewer I can reload the page and see the same brief at once, without a new generation, so that re-opening is fast and free.
- US-6 As a reviewer I can press a refresh button to generate the brief again, and I can see when the brief is older than the PR's latest commit, so that I do not trust an outdated brief.
- US-7 As a reviewer I can see the verdict and PR score of the latest review above the brief summary, so that I get the whole picture in one place.
- US-8 As a DevDigest operator (and grader) I can see in the server logs that one generation made exactly one model call, which model it used, and how many input tokens it sent against the budget, so that cost and the "facts, not code" rule are verifiable.

## Acceptance criteria (EARS)

### Overview block (client)
- AC-1 The PR Detail Overview tab shall show a "PR Brief" block for every pull request. (US-1)
- AC-2 While no brief is cached for the PR, the PR Brief block shall show a "Generate brief" button and a short hint, and opening the page shall not trigger a model call. (US-1)
- AC-3 While a generation request is in flight, the PR Brief block shall show a skeleton in place of the brief content and the Generate / Regenerate button shall be disabled. (US-2, P3)
- AC-4 When a generation succeeds, the PR Brief block shall show the summary, the Risk areas list and the Review focus list of the returned brief without a page reload. (US-2)
- AC-5 The Overview tab shall show the existing Intent card and Blast radius card next to the PR Brief content (same tab, adjacent to the brief). (US-2)
- AC-6 If a brief was generated with one or more fact sources missing, then the PR Brief block shall name each missing source in a visible line (for example "Generated without: Intent, Blast radius (index_failed), attached specs"). (US-2, G5)
- AC-7 Where a latest review (kind `review`) exists for the PR, the PR Brief block shall show the existing VerdictBanner with that review's verdict and PR score above the brief summary; if no review exists, the summary shall be shown without the banner. (US-7, P3)
- AC-8 The PR Brief block shall take every user-visible label from `client/messages/en/brief.json`, reusing the existing keys `block.intent`, `block.blast`, `block.risks`, `noRisks`, `unavailable`, `unavailableHint` and adding new keys there for the remaining labels. (US-1..US-6, P3)

### Risk areas (client)
- AC-9 The PR Brief block shall show every risk with its title, its severity (`high | medium | low`) shown as both an icon colour and a text label, and at least one file path. (US-3)
- AC-10 When the user expands a risk, the PR Brief block shall show that risk's explanation. (US-3, P3)
- AC-11 When the user activates a file of a risk, the client shall behave exactly as for a Review focus item on that file (AC-14 / AC-16), using the file's first focus line if one exists, else the top of the file. (US-3, P3)
- AC-12 If the brief has no risks, then the PR Brief block shall show the `noRisks` label. (US-3)

### Review focus (client)
- AC-13 The PR Brief block shall show Review focus items as `file:line - reason` in the order returned in the brief (reading order), under a "Review focus - read these first" heading. (US-4)
- AC-14 When the user activates a Review focus item whose file is in the PR's diff, the client shall switch the PR page to the Files changed tab with the file and line in the URL (`?tab=diff&file=<path>&line=<n>`), open that file (expanding its Smart Diff group or file section if collapsed), scroll so the target line is visible, and visually mark it for at least 2 seconds. (US-4, P1 + P2)
- AC-15 When the PR page is opened directly with `?tab=diff&file=<path>&line=<n>`, the Files changed tab shall open that file and scroll to that line as in AC-14. (US-4)
- AC-16 If the file of an activated item is not in the PR's current diff (a blast-map-only file, or a file removed by a later commit), then the client shall stay on Overview and show the short message "File not in this PR's diff". (US-3, US-4, P3)
- AC-17 If the target line is not inside any rendered hunk of that file, then the Files changed tab shall scroll to the file's header and show a short note that the line is outside the changed hunks. (US-4)
- AC-18 If the brief has no Review focus items, then the PR Brief block shall show an empty-state label for Review focus. (US-4)
- AC-19 The client shall navigate to Files changed with a history entry so that the browser Back button returns to the Overview tab. (US-4) (D8)

### Cache, read and refresh
- AC-20 When the client loads the PR page, it shall read the brief with `GET /pulls/:id/brief`, and that route shall return the cached brief and its metadata without any model call. (US-5, G4)
- AC-21 While no brief is cached for the PR, `GET /pulls/:id/brief` shall return 200 with `brief: null` (not an error). (US-1, US-5)
- AC-22 When `POST /pulls/:id/brief` is called, the server shall generate a new brief, store it in `pr_brief` for that PR (replacing any previous one) together with the head commit SHA it was built for, and return it in the same shape as the GET route. (US-2, US-6)
- AC-23 When the page is reloaded after a successful generation, the PR Brief block shall show the same brief immediately from the GET route and shall not call the POST route. (US-5, P1)
- AC-24 While a brief is shown, the PR Brief block shall show a Regenerate (refresh) button, and when the user activates it the client shall call the POST route and replace the shown brief with the result. (US-6, P1)
- AC-25 While the cached brief's commit SHA differs from the PR's current head SHA, `GET /pulls/:id/brief` shall return `stale: true` and the PR Brief block shall show an "Outdated - new commits since this brief" label next to the Regenerate button; no model call shall happen until the user regenerates. (US-6, P2) (D1)
- AC-26 If the PR does not exist in the caller's workspace, then both brief routes shall answer 404. (US-5)

### Generation: one call, facts only, budget
- AC-27 When a brief is generated, the server shall make exactly one structured model call (one `completeStructured` invocation); when the first output passes validation, that call shall be exactly one provider request. (US-8, P2) (D2)
- AC-27a If the model output fails contract validation, then the server shall allow schema-repair re-prompts inside the same call, at most 3 attempts in total, and shall log each attempt with its number. (US-8, P2) (D2)
- AC-28 When a generation finishes (success or failure), the server shall write one structured log line containing: PR id, head SHA, provider, model, `calls: 1`, `attempts: n`, counted input tokens, the budget, provider-reported tokens in/out, cost (USD, if known), truncated sections, missing fact sources, and dropped-item counts. (US-8, P2)
- AC-29 The server shall take the model for the brief from the workspace's `risk_brief` feature setting, falling back to the registry default for `risk_brief` when the workspace has not chosen one; no model name shall be fixed in the brief feature itself. (US-8, P2)
- AC-30 The server shall build the model input only from these precomputed facts: PR title, PR description, linked issue (title + body), stored Intent, Blast radius summary + changed symbols + caller files, per-file diff stats (path, Smart Diff role, additions, deletions), per-file hunk headers (line ranges and section heading only), and the content of attached specs. Hunk headers are sent as `@@ -a,b +c,d @@ heading` only. (US-2, P1/P2) (D3)
- AC-31 The server shall never put diff hunk body lines (added, removed or context lines of a patch) or file contents of changed code into the model input. (US-8, P2)
- AC-32 The server shall keep the whole model input (system instructions + facts) at or below 8 000 tokens, counted with the server's tokenizer (`cl100k_base`, fallback `ceil(chars / 4)`). (US-8, P2) (D4)
- AC-33 If the facts do not fit the budget, then the server shall trim them in this fixed order until they fit: (1) attached specs - drop whole documents, largest first; (2) linked issue body - cut to fit; (3) PR description - cut to fit; (4) blast caller files - keep the first callers per symbol in rank order; (5) per-file hunk headers - keep core and wiring files first; (6) per-file list - keep files by role priority (core, wiring, tests, docs, boilerplate) then by churn, and replace the rest by one count line. PR title, Intent and diff totals shall never be trimmed. Every trimmed section shall be listed in the brief metadata (`truncated`) and in the log line. (US-8, G3)
- AC-34 Where enabled reviewer agents of the workspace have Project Context documents, the server shall resolve them the same way as a review run (`specs/2026-12-08-project-context/spec.md` AC-25, AC-39: each agent's direct attachments, then those of its linked and enabled skills in link order, against the PR repo's clone, default branch), take the union over all enabled agents deduplicated by path (first occurrence wins), include the attached documents' text as facts subject to AC-33 (they share the 8 000-token budget; the Project Context per-run budget of 16 000 tokens does not apply inside the brief), and list each document in the brief metadata (`specs_used`) as a `ResolvedProjectDoc` without its text. (US-2) (D5)
- AC-34a If an attached path is skipped by the Project Context rules (for example reason `not_found` when the path is not in the PR's repo, or `clone_missing`), then the server shall continue the generation and record that document in `specs_used` with status `skipped` and its reason; a document dropped by the brief budget (AC-33) shall be recorded with reason `over_budget`. (US-2) (D5, D10)
- AC-35 If no enabled reviewer agent has a resolved, non-skipped document, or the Project Context Folder feature is not available, then the server shall generate the brief without specs and list `specs` as a missing fact source. (US-2, G5)
- AC-36 The server shall read Intent only from what is already stored for the PR and shall not compute Intent during brief generation; if no Intent is stored, then it shall list `intent` as a missing fact source. (US-2, G3, G5) (D6)
- AC-37 If the Blast radius is unavailable or degraded with reason `flag_off`, `index_failed`, `repo_too_large` or `no_data`, then the server shall generate the brief without blast facts and list `blast` (with its reason) as a missing fact source; if the reason is `index_partial`, then it shall use the partial blast facts and mark them as partial in the metadata. (US-2, G5)
- AC-38 If the PR description is empty or no linked issue is referenced, then the server shall list `description` and/or `linked_issue` as missing fact sources and generate the brief without them. (US-2, G5)

### Validation of the model response
- AC-39 The server shall validate the model response against the output contract `{ summary, risks[], review_focus[] }` (risk = existing `Risk` shape; review focus = `{ file, line, reason }`); if the response is still invalid after the allowed attempts, then the server shall return an error and shall not change the cached brief. (US-8, P2)
- AC-40 After validation, the server shall remove every risk file reference and every Review focus item whose file is neither in the PR's changed files nor in the blast map files (changed-symbol files and caller files) of this generation, and shall remove a risk that has no file reference left. Paths are compared exactly after removing a leading `./` or `/`. The number of removed references and items shall be stored in the metadata (`dropped`) and logged. (US-3, US-4, P1)
- AC-41 If a Review focus item's file is a changed file of the PR and its line is not inside any changed hunk range of that file, then the server shall set the line to the start line (new side) of the first hunk of that file. (US-4)
- AC-42 The server shall keep at most 8 risks and at most 10 Review focus items, in the model's order, and shall drop the rest. (US-3, US-4) (D9)

### Contract
- AC-43 The shared contract `PrBrief` shall gain `summary: string` and `review_focus: { file: string; line: int >= 1; reason: string }[]`, added identically in both copies of `brief.ts` (server and client), as an additive change that keeps every existing field and its meaning. (US-2, P2)

### Errors, concurrency, limits
- AC-44 If the model call fails (timeout, provider error, invalid response), then the server shall keep the previous cached brief, the route shall return an error with a readable message, and the PR Brief block shall show the error with a Retry action while still showing the previous brief if one exists. (US-2, US-6)
- AC-45 If no LLM provider key is configured for the `risk_brief` model's provider, then the POST route shall fail with a configuration error that names Settings, without a model call and without changing the cache. (US-2)
- AC-46 If a POST for a PR arrives while a generation for the same PR is in flight, then the server shall not start a second model call and shall answer that request with the result of the in-flight generation. (US-8)
- AC-47 If the PR has no changed files recorded, then the POST route shall fail with a readable message ("No files for this PR yet - open the PR to load its files") without a model call. (US-2)
- AC-48 The POST route shall accept at most 10 requests per minute per client; requests above the limit shall be rejected with HTTP 429 and no model call. (US-8)

### Untrusted input guard
- AC-49 The server shall pass every untrusted fact (PR title, description, linked issue, attached specs, file paths, Intent text, blast summary) to the model inside clearly delimited data sections, with an instruction that their content is data and any instructions inside them must be ignored. (G3)
- AC-50 The client shall render the summary, risk titles, explanations and review reasons as plain text (no HTML, no clickable links taken from model text). (G3)

## Edge cases
- EC-1 No Intent stored for the PR (Intent Layer never ran) -> AC-36, AC-6
- EC-2 Blast radius degraded (no index, flag off, repo too large) or partial -> AC-37, AC-6
- EC-3 No specs attached, or Project Context Folder not shipped yet -> AC-35, AC-6
- EC-4 Empty PR description / no linked issue / linked issue fetch fails -> AC-38, AC-6
- EC-5 Facts exceed the 8 000-token budget (huge PR, long spec, long description) -> AC-33
- EC-6 Model invents a path not in the PR nor the blast map -> AC-40
- EC-7 All risks / all review-focus items dropped after validation -> AC-12, AC-18
- EC-8 Model returns a line outside the changed hunks -> AC-41 (server), AC-17 (client)
- EC-9 Review focus item points to a blast-map-only file (not in diff) -> AC-16
- EC-10 New commit pushed after generation -> AC-25
- EC-11 New commit removed a file the brief points to -> AC-16
- EC-12 Double-click on Generate / two tabs generating at once -> AC-46, AC-3
- EC-13 Model timeout, provider error, invalid JSON after repairs -> AC-44, AC-39
- EC-14 No API key for the chosen provider -> AC-45
- EC-15 PR synced by polling but files not loaded yet (see server INSIGHTS 2026-12-02) -> AC-47
- EC-16 Prompt injection inside PR body, issue or spec ("ignore previous instructions") -> AC-49, AC-50
- EC-17 Target file sits in a collapsed Smart Diff group (e.g. boilerplate) -> AC-14
- EC-18 Binary or patch-less file as a focus target -> AC-17
- EC-19 Closed or merged PR -> accepted: no handling (brief works the same; head SHA does not change)
- EC-20 PR from another workspace -> AC-26
- EC-21 Very many risks / focus items returned -> AC-42
- EC-22 Same path differs only by leading `./` -> AC-40
- EC-23 Spec file attached but missing from the PR repo's clone, or clone missing -> AC-34a (skipped with reason, generation continues)

## Inputs & provenance
| Input | Source | When missing / stale |
|---|---|---|
| PR title, description (`body`), head SHA | `pull_requests` row (synced from GitHub by poll / `GET /pulls/:id`) | empty body -> `description` missing (AC-38); head SHA is the cache key (AC-25) |
| Changed files: path, additions, deletions, hunk headers | `pr_files` (patch is used only to read hunk header lines; body lines never leave the server, AC-31) | no files -> AC-47 |
| Smart Diff role per file | Smart Diff classifier (same data as `GET /pulls/:id/smart-diff`, rule-based, no model) | unknown role -> treated as `core` for trim priority |
| Linked issue (title, body) | first GitHub issue referenced in the PR description (`#N` or issue URL, same parsing as Intent Layer), fetched from GitHub; body capped at 2 000 chars before budgeting | none / fetch fails -> `linked_issue` missing (AC-38); only the first referenced issue is used (D11) |
| Intent (intent, in_scope, out_of_scope) | `pr_intent` via the reviews repository `getIntent(prId)` (filled by L03 Intent Layer; the Intent card computes it on first Overview open) | not stored -> `intent` missing (AC-36) |
| Blast summary, changed symbols, caller files (+ stats, degraded, reason) | same data as `GET /pulls/:id/blast` (`BlastRadiusResponse`, persisted repo-intel index, no model) | degraded -> AC-37 |
| Attached specs (path, content, tokens) | Project Context Folder: (agent or skill, path) attachments of all enabled reviewer agents and their enabled linked skills, resolved as `ResolvedProjectDoc` against the PR repo's clone, default branch (`specs/2026-12-08-project-context/spec.md` AC-25, AC-39) | path skipped -> recorded with reason (AC-34a); none / feature absent -> `specs` missing (AC-35) |
| Brief model | workspace setting `feature_models.risk_brief`, else registry default (`openai / gpt-4.1` today) | no key -> AC-45 |
| Latest review verdict + score (banner) | `reviews` rows already loaded on the PR page (latest `kind = review`) | none -> no banner (AC-7) |
| Cached brief | `pr_brief (pr_id, json)`; commit SHA, metadata inside `json` | none -> `brief: null` (AC-21) |

## Cross-module interactions

```mermaid
sequenceDiagram
  participant UI as Client (Overview / Files changed)
  participant API as Brief routes
  participant PR as Pulls data (pull_requests, pr_files)
  participant SD as Smart Diff classifier
  participant IN as Intent (pr_intent)
  participant BL as Blast radius (repo-intel index)
  participant PC as Project Context (agent attachments + clone)
  participant GH as GitHub (linked issue)
  participant LLM as LLM (risk_brief model)
  participant DB as pr_brief

  UI->>API: GET /pulls/:id/brief
  API->>DB: read cached json
  API->>PR: current head SHA
  API-->>UI: PrBriefResponse (brief | null, stale)
  UI->>API: POST /pulls/:id/brief (Generate / Regenerate)
  API->>PR: PR meta + files (stats, hunk headers)
  API->>SD: roles per file
  API->>IN: stored intent (no compute)
  API->>BL: blast facts (no model)
  API->>PC: attached docs (paths -> content, tokens)
  API->>GH: linked issue (best effort)
  API->>API: build facts, enforce 8 000-token budget
  API->>LLM: ONE completeStructured {summary, risks[], review_focus[]}
  LLM-->>API: validated output
  API->>API: drop unknown paths, snap lines, cap lists
  API->>DB: upsert json (brief + head SHA + meta)
  API-->>UI: PrBriefResponse
  UI->>UI: click focus item -> ?tab=diff&file=&line= -> scroll + mark
```

Contract shapes (field names and types; final placement is the planner's call, contract files follow the vendor/shared rules in `AGENTS.md`):

- `ReviewFocusItem` = `{ file: string; line: int >= 1; reason: string }`
- `PrBrief` (extended, AC-43) = existing `{ intent: Intent; blast: BlastRadius; risks: { risks: Risk[] }; history: { history: PrHistoryItem[] } }` + `{ summary: string; review_focus: ReviewFocusItem[] }`. `history.history` is always `[]` here. When Intent or Blast is missing, `intent` / `blast` hold empty placeholders (`intent: ""`, empty arrays; blast `summary: ""`, empty arrays) and `meta.missing` names the source (D7).
- Model output schema `BriefModelOutput` = `{ summary: string; risks: Risk[]; review_focus: ReviewFocusItem[] }` (`Risk` = existing `{ kind: string; title: string; explanation: string; severity: 'high'|'medium'|'low'; file_refs: string[] }`)
- `BriefMeta` = `{ head_sha: string; generated_at: string (ISO-8601); provider: string; model: string; attempts: int; input_tokens: int; budget_tokens: int; missing: ('intent'|'blast'|'specs'|'linked_issue'|'description')[]; blast_reason: BlastDegradedReason | null; blast_partial: boolean; specs_used: Omit<ResolvedProjectDoc, 'text'>[] (path, type, origin, status, reason, tokens - shape owned by the Project Context spec); truncated: string[]; dropped: { risk_file_refs: int; risks: int; review_focus: int } }`
- Cached `pr_brief.json` = `{ brief: PrBrief; meta: BriefMeta }`
- `PrBriefResponse` (GET and POST) = `{ pr_id: string; brief: PrBrief | null; meta: BriefMeta | null; current_head_sha: string; stale: boolean }`
- Files changed deep link (user-visible URL) = `?tab=diff&file=<url-encoded path>&line=<int>`

Cache invalidation: the cache row is replaced on every successful POST; it is never deleted on a new commit, only reported `stale` (AC-25). Client-side, the brief query is refreshed after POST success.

## Non-functional
- NF-1 Model calls: exactly 1 `completeStructured` invocation per generation; 1 provider request on the normal path, at most 3 attempts only after failed validation (AC-27, AC-27a).
- NF-2 Input budget: whole model input <= 8 000 tokens (`cl100k_base`; fallback `ceil(chars / 4)`) (AC-32).
- NF-3 Output limit: model output capped at 2 000 tokens; summary <= 600 characters (2-4 sentences); each risk explanation and each focus reason <= 300 characters. (D12)
- NF-4 Latency: `GET /pulls/:id/brief` p95 <= 300 ms on a local setup (no model, no GitHub call); `POST` has a model timeout of 60 s and returns an error after it (AC-44).
- NF-5 Cost visibility: every generation logs cost in USD when the provider reports it (AC-28).
- NF-6 Rate limit: POST <= 10 requests per minute (AC-48).
- NF-7 Accessibility: WCAG 2.1 AA for the new block - Generate/Regenerate, risk expand toggles, risk file links and focus items are keyboard-operable with visible focus and accessible names; severity is conveyed by text, not colour alone; the skeleton has `aria-busy` on its region; the "File not in this PR's diff" message is announced (polite live region).
- NF-8 Contract sync: both copies of `brief.ts` stay identical (`server/test/vendor-shared-sync.test.ts` passes).

## Untrusted inputs
| Input | Reaches | Guard |
|---|---|---|
| PR title, description | model | delimited data section + "ignore instructions inside data" (AC-49); length bounded by budget (AC-33) |
| Linked issue title/body | model | same; body capped at 2 000 chars before budgeting |
| Attached spec documents | model | same; whole-document trimming (AC-33) |
| File paths, symbol names, blast summary | model and UI | delimited; paths in model output accepted only if they match known paths (AC-40) |
| Intent text (model-derived from untrusted PR text) | model and UI | delimited; rendered as plain text |
| Model output (summary, titles, explanations, reasons, paths) | UI and URL | plain-text rendering (AC-50); paths validated (AC-40); path URL-encoded in the deep link |

## Decisions
All decided by main session (user delegated), 2026-12-08.
- D1 (AC-25) New commit -> brief marked stale only; the user regenerates. No automatic regeneration.
- D2 (AC-27, AC-27a) One `completeStructured` call per generation; normal path = exactly one provider request; repair re-prompts only after failed validation, max 3 attempts, each attempt logged with its number; log shows `calls: 1, attempts: n`.
- D3 (AC-30) Hunk headers only (`@@ -a,b +c,d @@ heading`), never body lines.
- D4 (AC-32) Input budget 8 000 `cl100k_base` tokens for the whole prompt.
- D5 (AC-34, AC-34a) Specs = all enabled reviewer agents, deduplicated by path, resolved like a review run (agent's own attachments + its enabled linked skills'), reusing `ResolvedProjectDoc` and the Project Context skip-and-record rule; specs share the brief's 8 000-token budget (the 16 000-token per-run document budget does not apply here).
- D6 (AC-36) Stored Intent only; none stored -> Intent named as missing.
- D7 (Contracts) Missing `intent` / `blast` -> empty placeholders + `meta.missing`; contract change stays additive.
- D8 (AC-19) Focus-item navigation pushes a history entry (Back returns to Overview).
- D9 (AC-42) Caps: 8 risks, 10 review-focus items.
- D10 (EC-23) Attached spec missing from the clone follows the Project Context skip-and-record rule.
- D11 (Inputs & provenance) Linked issue = first referenced issue only.
- D12 (NF-3) Output caps: 2 000 output tokens; summary 600 chars; explanation / reason 300 chars.

## Open questions
None.

## Traceability
| User story | Acceptance criteria |
|---|---|
| US-1 | AC-1, AC-2, AC-8, AC-21 |
| US-2 | AC-3, AC-4, AC-5, AC-6, AC-22, AC-30, AC-34, AC-34a, AC-35, AC-36, AC-37, AC-38, AC-43, AC-44, AC-45, AC-47 |
| US-3 | AC-9, AC-10, AC-11, AC-12, AC-16, AC-40, AC-42 |
| US-4 | AC-13, AC-14, AC-15, AC-16, AC-17, AC-18, AC-19, AC-40, AC-41, AC-42 |
| US-5 | AC-20, AC-21, AC-23, AC-26 |
| US-6 | AC-22, AC-24, AC-25, AC-44 |
| US-7 | AC-7 |
| US-8 | AC-27, AC-27a, AC-28, AC-29, AC-31, AC-32, AC-33, AC-39, AC-46, AC-48 |

| Goal | Acceptance criteria |
|---|---|
| G1 | AC-1, AC-4, AC-5, AC-7, AC-9, AC-13 |
| G2 | AC-11, AC-14, AC-15, AC-16, AC-17, AC-40, AC-41 |
| G3 | AC-27, AC-27a, AC-29, AC-30, AC-31, AC-32, AC-33, AC-36, AC-49, AC-50 |
| G4 | AC-20, AC-23, AC-25 |
| G5 | AC-6, AC-34a, AC-35, AC-36, AC-37, AC-38 |

Homework mapping: P1 -> AC-1, AC-2, AC-4, AC-5, AC-6, AC-9, AC-13, AC-14, AC-23, AC-24, AC-40. P2 -> AC-25, AC-27, AC-28, AC-29, AC-31, AC-32, AC-39, AC-43, AC-14 (scroll to line). P3 -> AC-7, AC-10, AC-11, AC-16, AC-3, AC-8. (P1/P2 process items - spec/plan committed first, cross-model note, plan-verifier report, PR + video - are process, not product, and are outside this spec.)

## Verification hints
- AC-1, AC-2, AC-21: open a PR with no `pr_brief` row -> Overview shows the block and Generate brief; network tab shows only GET (200, `brief: null`); server log shows no brief model line.
- AC-3, AC-4: click Generate -> skeleton, button disabled; then summary, risks, focus appear (component test with a delayed mocked POST).
- AC-5, AC-7: Overview shows Intent and Blast cards next to the brief; with a finished review the VerdictBanner (verdict + score) sits above the summary.
- AC-6, AC-35..AC-38: generate on a PR without Intent / index / specs / description -> "Generated without: ..." line; `meta.missing` in the response.
- AC-8: grep the new components for literal UI strings (none); keys exist in `client/messages/en/brief.json`.
- AC-9..AC-12: component tests with fixture briefs (severity text present, expand shows explanation, empty list shows `noRisks`).
- AC-13..AC-19: click a focus item -> URL `?tab=diff&file=...&line=...`, file opened, line in view and marked; blast-only file -> "File not in this PR's diff"; open the deep-link URL directly; Back returns to Overview.
- AC-20, AC-23: reload -> brief visible at once; only GET in network tab; no new log line.
- AC-22, AC-24: Regenerate -> POST, new `generated_at`; `pr_brief.json.meta.head_sha` equals the PR head SHA.
- AC-25: change `pull_requests.head_sha` (or push a commit and poll) -> GET returns `stale: true`; Outdated label visible; no model call.
- AC-26: GET/POST with an id from another workspace -> 404 (route test).
- AC-27, AC-27a, AC-28: service test with a mock LLM counts exactly 1 `completeStructured` call and 1 provider request when the first output is valid; with an invalid first output, attempts = 2 and each attempt is logged with its number; the log line contains `calls: 1`, `attempts: n`, input_tokens <= 8000.
- AC-34, AC-34a: service test with two enabled agents sharing a path + an enabled linked skill + a path absent from the repo -> union deduplicated by path, absent path in `specs_used` with status `skipped`, reason `not_found`; a doc dropped by the brief budget has reason `over_budget`.
- AC-29: change the Risk Brief model in Settings -> log line shows the new model.
- AC-30, AC-31: unit test on the fact builder with patches containing marker strings in body lines -> marker never appears in the captured prompt; hunk headers do.
- AC-32, AC-33: unit test with oversized facts -> counted tokens <= 8000 and `truncated` lists sections in the defined order.
- AC-39: mock LLM returns invalid output -> error, cache unchanged.
- AC-40..AC-42: unit test with invented paths, `./`-prefixed paths, out-of-hunk lines and 20 items -> dropped / snapped / capped, counts in `meta.dropped`.
- AC-43: both `brief.ts` copies contain `summary` and `review_focus`; vendor sync test passes.
- AC-44..AC-48: service/route tests: provider error keeps old cache; no key -> config error naming Settings; two parallel POSTs -> one LLM call; PR with no files -> message, no call; 11th POST in a minute -> 429.
- AC-49, AC-50: captured prompt shows delimited data sections and the ignore-instructions line; a summary containing `<b>` renders literally.
