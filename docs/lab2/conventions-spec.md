# Spec — Conventions Extractor + API Contract Reviewer (Homework 2)

Status: **v1.0 — approved for implementation (2026-12-02)** · Branch: `lab/l02-skills` (one PR with the lab, as the mentor prefers)
Sources: GoIT L02 «Домашнє завдання» (P1/P2/P3 + «Як перевірити») · mentor checklist `hw2-criteria.md`
**criteria 38–53** · design `Dev Digest 2.zip` (`screen_conv_conf.jsx`) + mentor screenshots
(empty state; cards with rule · category · evidence · confidence · Accept/Reject) · Telegram clarifications
(the checklist is the grading source; one PR is fine). When sources disagree, the checklist wins.

Already done in the lab: skills CRUD/versions/import, agent Skills tab, run injection + trace
(criteria 1–37), **API Contract Reviewer with 4 skills (crit 43)**, one skill imported (P3), experiment.

## 1. Goal
The Extractor scans a repository, proposes coding conventions, each **backed by real code evidence**,
and lets the user accept / reject / edit them and turn the accepted ones into a `repo-conventions` skill.
The code picks the files and verifies the evidence; the model is called **once** per scan.

## 2. What already exists (reuse)
| Piece | Where |
|---|---|
| Table `conventions` (rule, evidence_path, evidence_snippet, confidence, accepted, repo_id, workspace_id) | `server/src/db/schema/knowledge.ts:31` |
| Contract `ConventionCandidate` (read-only) | `vendor/shared/contracts/knowledge.ts:144` |
| File sampling without a model: `repoIntel.getConventionSamples(repoId, n)` (ranked, no tests/configs/migrations) | `server/src/modules/repo-intel/service.ts:630` |
| Safe file reads from a clone (no symlink escape, size cap) | `server/src/platform/contained-read.ts` (`readContainedFile`) |
| Feature model `conventions` + resolver; Settings → Models row with search | `server/src/modules/settings/feature-models.ts`, `SettingsModels.tsx` |
| Structured LLM call `completeStructured({schema, schemaName})` + mock `structuredBySchema` | `vendor/shared/adapters.ts:82`, `server/src/adapters/mocks.ts:53` |
| Skills service (type `convention`, source `extracted` exist in the enums) | `server/src/modules/skills/*` |
| UI strings `client/messages/en/conventions.json`; sidebar recognises `/conventions` | `client/src/components/app-shell/helpers.ts` |
| GitHub file links | `client/src/lib/github-urls.ts` (`githubBlobUrl`) |

## 3. Domain rules
- C1. A scan belongs to one repo of one workspace; all reads/writes scoped by `workspaceId` + `repoId`.
- C2. **Sampling is code only:** configs (`eslint.config.*`, `.eslintrc*`, `tsconfig*.json`, `.prettierrc*`,
  `prettier.config.*`, at the repo root and in first-level package dirs) + top-12 from `getConventionSamples()`.
  The index holds only TS/JS, so places it leaves free (all 12 in a C# repo) go to `.cs` files of the clone,
  spread over the folders, without tests, EF migrations and generated code.
  Each file is read with `readContainedFile` and truncated (≤ 300 lines / 12 KB) before it goes to the prompt.
- C3. **One model call per scan** (`completeStructured`, `schemaName: 'ConventionExtraction'`), model from
  Settings → Models → Conventions (`resolveFeatureModel`). Sampled files are wrapped as untrusted input.
- C4. **Evidence gate in code, before the DB:** a candidate is kept only if `evidence_path` is one of the
  sampled files, the file exists in the clone, and `evidence_snippet` occurs in it (whitespace-normalised).
  Line numbers are recomputed from where the snippet is found. Dropped candidates are counted, not stored.
- C5. Statuses: `pending` → `accepted` | `rejected` (and back). Rejected stays rejected across reloads and
  re-scans and never enters a skill.
- C6. **Re-scan** replaces only `pending` rows; `accepted` and `rejected` rows are kept, and a new candidate
  whose normalised rule equals a kept one is not inserted again (no duplicates).
- C7. Inline edit changes the rule text only; evidence is immutable (it was verified by code).
- C8. **Create skill** builds a draft from accepted conventions only (name `repo-conventions`, type `convention`,
  source `extracted`, markdown body: header + one section per rule with its evidence); the user edits name,
  description and body in a modal before saving. If `repo-conventions` already exists, saving creates a **new
  version** of it (re-scan → re-create stays a clean history), not a duplicate.
- C8b. **Several skills (P3):** the modal offers *One skill* (default, `repo-conventions`, crit 42) or
  *One per category* — one draft per category of accepted conventions, named `repo-conventions-<category-slug>`,
  each editable before saving; the same new-version rule as C8 applies to every name.
- C9. Linking the skill to an agent is done in the agent's Skills tab (lab feature); runs show it in the trace.

## 4. Server
### 4.1 Migration `0011` (new, generated — existing migrations untouched)
`conventions`: + `category text`, `evidence_line_start int`, `evidence_line_end int`,
`status text not null default 'pending'` (check in `pending|accepted|rejected`), `created_at`, `updated_at`;
backfill `status = accepted ? 'accepted' : 'pending'` (the `accepted` column stays for compatibility).
New `convention_scans` (`repo_id` pk → repos, `workspace_id`, `scanned_at`, `sample_count`, `kept_count`,
`dropped_count`, `model`). *(Optionally also the `skills(workspace_id, name)` unique index — improvement W8.)*

### 4.2 Contract — NEW file `contracts/conventions.ts` (identical copy in client)
`Convention` = `ConventionCandidate` + `category`, `evidence_line_start`, `evidence_line_end`,
`status`, `updated_at`; `ConventionScan` (`scanned_at`, `sample_count`, `kept_count`, `dropped_count`, `model`);
`ConventionList` = `{ scan: ConventionScan | null, items: Convention[] }`; `ConventionPatch` = `{ rule?, status? }`;
`ConventionExtraction` (model output schema: `candidates[]` of `{ category, rule, evidence_path,
evidence_snippet, confidence 0..1 }`, ≤ 15); `ConventionSkillDraft` (`name, description, body`);
`ConventionSkillCreate` (same, user-edited).

### 4.3 Module `server/src/modules/conventions/` (onion: routes → service → repository + helpers)
| Route | Behaviour |
|---|---|
| `POST /repos/:id/conventions/extract` | C2 → C3 → C4 → C6 (tx) → upsert `convention_scans` → `ConventionList` |
| `GET /repos/:id/conventions` | `ConventionList` (pending/accepted first, rejected last; `scan: null` = never scanned) |
| `PATCH /conventions/:id` | `ConventionPatch` (accept / reject / edit rule) → `Convention` |
| `GET /repos/:id/conventions/skill-draft?mode=single|per-category` | C8/C8b drafts from accepted (422 if none) → `ConventionSkillDraft[]` |
| `POST /repos/:id/conventions/skills` | body `{ skills: ConventionSkillCreate[] }` → create each (type `convention`, source `extracted`) or a new version of an existing name, in one transaction → `Skill[]` |
Pure helpers (unit-tested): config-file matching, prompt assembly, snippet normalisation + line lookup,
rule normalisation for dedupe, draft builder. Errors: no clone / not indexed → `ValidationError` with a clear
message; model failure → `ExternalServiceError` (UI shows it, crit P3).

## 5. Client
- Sidebar SKILLS LAB: **Conventions** (`/repos/:repoId/conventions`, between Skills and Agents) (crit 44).
- Page `app/repos/[repoId]/conventions/page.tsx` → `_components/ConventionsView`:
  - header "Conventions in `<owner/name>`", subtitle "Detected from N sample files · last scan X ago",
    "**K of M accepted**", **Run Scan** (first run) / **Re-scan** (after), **Create skill** (enabled when K ≥ 1) (crit 45, 50);
  - empty state with Run extraction (screenshot 1); scanning state; error state with the server message;
  - `ConventionCard`: rule (bold), category pill, evidence block (`path:start–end`, link to GitHub blob,
    snippet), confidence bar + %, **Accept / Reject / Edit** (inline textarea, Save/Cancel); accepted → green
    edge + "Accepted", rejected → dimmed + "Rejected" (crit 46–49).
  - `CreateConventionSkillModal`: explains it is built from K accepted conventions; mode switch **One skill /
    One per category** (P3); for each draft Name, Description, Body (markdown editor with ≈ tokens);
    Cancel / **Create skill(s)** → toast + link to Skills (crit 41, 51, 52).
- Hooks `src/lib/hooks/conventions.ts` (keys `["conventions", repoId]`; create-skill invalidates `["skills"]`).
- All strings in `messages/en/conventions.json` (extend the existing keys).
- Settings → Models → Conventions: already present; for the demo pick `openrouter / deepseek/deepseek-v4-flash`
  (no OpenAI key here) (crit 53).

## 6. Acceptance → criteria map
| Crit | Covered by |
|---|---|
| 38 extract route, persistent | §4.3 extract + DB |
| 39 sampling without LLM | C2, unit test asserts 0 LLM calls during sampling |
| 40 candidate format | `ConventionExtraction` schema (category, rule, evidence file+lines, confidence) |
| 41, 51 modal with editable body + metadata | §5 modal |
| 42 accepted → `repo-conventions` | C8, endpoint `/conventions/skill` |
| 43 4 API Contract skills | done in the lab |
| 44 Conventions in SKILLS LAB | §5 sidebar |
| 45 Run Scan / Re-scan | §5 header |
| 46–49 cards, Accept/Reject/Edit, reject persists, inline edit | §5 card + C5/C7 |
| 50 Create skill after ≥1 accept | §5 header |
| 52 new skill on Skills page | invalidation of `["skills"]` |
| 53 Settings → Models → Conventions | existing row |
| HW P2/P3 | evidence links, code-side drop, 1 call/scan, type+source, mock-LLM tests, dedupe, empty/error states, texts |

## 7. Tests
- **server unit:** config matching; sampling = configs + top-12 and **no model call**; evidence gate (missing file,
  snippet not found, path outside samples → dropped; whitespace-normalised match; line numbers); rule dedupe;
  draft from accepted only; extraction service with `MockLLMProvider({ structuredBySchema: { ConventionExtraction } })`
  → exactly 1 `completeStructured` call.
- **server integration** (`conventions.it.test.ts`): extract persists and survives reload; reject persists;
  re-scan keeps accepted/rejected and adds no duplicates; create skill → `type convention`, `source extracted`,
  body contains accepted and not rejected; second create → v2 of the same skill.
- **client:** ConventionCard (accept/reject/edit inline), ConventionsView states (empty/scanning/error/list,
  Create skill disabled until an accept), CreateConventionSkillModal (edit + submit payload).
- Manual + demo per «Як перевірити»; `/pr-self-review` on the diff.

## 8. Demo video (the required 1–3 min, «Як перевірити»)
Conventions page → Run Scan → list → accept 2, reject 1 → Create skill → show the body has the 2 accepted
and not the rejected one → agent Skills tab: link `repo-conventions` → Run Review on a PR → trace: the skills
block with `repo-conventions` → one sentence: *"Files are chosen by code so the input is deterministic,
cheap and auditable — the model only reads what we can show as evidence."*

## 9. Decisions (2026-12-02)
- **D1.** Migration `0011` also adds the unique index `skills(workspace_id, name)` (improvement W8); the skills
  service maps pg `23505` to `ValidationError`.
- **D2.** Scan target: the fork `maksimvoevodskij81/dev-digest` (cloned, indexed).
- **D3.** P3 "several skills" is in scope: *One skill* (default) / *One per category* (C8b).
