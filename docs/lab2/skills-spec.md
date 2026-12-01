# Spec — Skills for reviewer agents (Lab 2)

Status: **v1.0 — approved for implementation (2026-12-01)** · Branch: `lab/l02-skills` · Owner: maksimvoevodskij81
Sources: GoIT L02 Hands-On Lab · mentor checklist `hw2-criteria.md` (criteria **1–37**; 38–53 = HW Conventions, separate spec)
· design `Dev Digest 2.zip` (`screen_skills.jsx`, `screen_agents.jsx`, `screen_trace.jsx`, `chrome.jsx`)
· analysis `docs/lab2/improvement-plan.md` §0. **When design and checklist disagree, the checklist wins** (mentor).

Criteria 1–5, 21 (AGENTS.md, dev skills, pr-self-review) are already done in commits `8bcf92d`, `1d1aa43`.

## 1. Goal
A skill = reusable markdown rules (name, description, type, body). Skills are stored in the DB,
managed in the UI, attached to agents in a chosen order, and injected into the review prompt.
The effect is visible: which skills went into a run, in which order, how many tokens they cost.
Skills are **text only** — nothing in a skill is ever executed.

Out of scope: community search, import from URL, Evals/Stats/Context tabs, memory, parallel agents,
skill file trees.

## 2. What already exists (reuse, don't rebuild)
| Piece | Where |
|---|---|
| Tables `skills`, `skill_versions (skill_id, version, body, created_at)`, `agent_skills (agent_id, skill_id, order)` | `server/src/db/schema/skills.ts`, `agents.ts:51-62` — migration 0000, **no new migration needed** |
| Enums: type `rubric·convention·security·custom`; source `manual·imported_url·extracted·community` | same |
| Contracts `Skill`, `SkillType`, `SkillSource`, `AgentSkillLink` | `vendor/shared/contracts/knowledge.ts:114-194` (read-only) |
| `GET/POST /agents/:id/skills` (set order / link one), `linkedSkills()` ordered by `order` | `server/src/modules/agents/*` |
| Prompt slot `## Skills / rules` from `skills: string[]` | `reviewer-core/src/prompt.ts:88,109` |
| Trace renders `assembly.skills` when not null; skills colour | `client/.../RunTraceDrawer/_components/TraceBody/TraceBody.tsx:85`, `constants.ts:16` |
| UI primitives `Modal`, `Drawer`, `Markdown`, `Toggle`, `Badge`, `EmptyState`, `ErrorState` | `client/src/vendor/ui` |
| i18n keys for skills page and agent Skills tab | `client/messages/en/skills.json`, `agents.json:48,90-94` |
| `/skills` route recognised by the shell | `client/src/components/app-shell/helpers.ts:33` |

**Gap:** `run-executor.ts:191-212` never loads skills → the skills block is always empty today.

## 3. Domain rules
- R1. A skill belongs to one workspace; every read/write is scoped by `workspaceId`.
- R2. Create → `version = 1` + row in `skill_versions`. Update that changes `body` → `version + 1` + new
  `skill_versions` row. Metadata-only update (name, description, type, enabled) keeps the version.
- R3. Restore(v) → body of v becomes the current body as a **new** version (history is never rewritten).
- R4. Linking: an agent links any number of skills of its workspace; the link order is the prompt order.
  Linking a skill from another workspace → `NotFoundError` (fix of analysis §0.1).
- R5. A skill enters a run only if it is **linked to the agent AND `skills.enabled = true`**. Order = link order.
- R6. Delete skill → cascades its links and versions (FK cascade).
- R7. Import never saves by itself: it returns a preview; saving is a normal create with `source = imported_url`
  (shown as "Imported" — design label). Only the markdown core is read; any other file is listed as ignored.

## 4. Server
### 4.1 Contracts — NEW file, identical copy in both packages
`server/src/vendor/shared/contracts/skills.ts` ≡ `client/src/vendor/shared/contracts/skills.ts`, imported by deep
path `@devdigest/shared/contracts/skills` (like `contracts/run-cost`) — the shared `index.ts` stays untouched.
```ts
SkillListItem   = Skill & { agent_count: number }
SkillVersion    = { version: number; body: string; created_at: string; current: boolean }
SkillCreateInput= { name; description?; type: SkillType; body; enabled?; source?: 'manual'|'imported_url' }
SkillUpdateInput= Partial<{ name; description; type; body; enabled }>
SkillRestoreInput = { version: number }
SkillImportRequest = { filename: string; content_base64: string }      // ≤ 5 MB
SkillImportPreview = { name; description; type: SkillType; body; source_file: string; ignored_files: string[] }
AgentSkillCounts = Record<string /*agentId*/, number>
```

### 4.2 Module `server/src/modules/skills/` (onion-architecture)
`routes.ts` → `service.ts` → `repository.ts` + `helpers.ts` (+ `constants.ts`). Registered in
`modules/index.ts`; `skillsRepo` getter in `platform/container.ts`; row types in `db/rows.ts`.

| Route | Service | Notes |
|---|---|---|
| `GET /skills` | `list(ws)` | with `agent_count` (one grouped query, no N+1) |
| `POST /skills` | `create(ws, input)` | tx: insert skill + v1 |
| `GET /skills/:id` | `get(ws, id)` | 404 if not in ws |
| `PUT /skills/:id` | `update(ws, id, input)` | tx: bump version + insert version when body changed (R2) |
| `DELETE /skills/:id` | `delete(ws, id)` | 204 |
| `GET /skills/:id/versions` | `versions(ws, id)` | newest first, `current` flag |
| `POST /skills/:id/restore` | `restore(ws, id, v)` | R3, tx |
| `POST /skills/import` | `previewImport(req)` | R7; no DB write |

Import (`helpers.ts`, pure, unit-tested):
- `.md` → parse optional YAML-like frontmatter (`name`, `description`, `type`), body = rest.
- `.zip` → unzip in memory with **`fflate`** (new server dep via `pnpm add fflate`); pick `SKILL.md`
  (any case) else the first top-level `.md`; every other entry → `ignored_files`.
  Limits: archive ≤ 5 MB, ≤ 200 entries, entry path must not contain `..` or start with `/`.
- Unknown extension → `ValidationError`. Missing name → derived from file name (kebab-case).

### 4.3 Agents module changes
- `setSkills` / `linkSkill`: verify every `skillId` belongs to `ws` (R4); `setSkills` runs in one transaction (analysis §0.2).
- `GET /agents/:id/skills` route → single service call (analysis §0.3).
- New `GET /agents/skill-counts` → `AgentSkillCounts` (for agent tiles, crit 32).

### 4.4 Review run
`modules/reviews/run-executor.ts` (~L200), before `reviewPullRequest`:
```ts
const linked = await container.agentsRepo.linkedSkills(agent.id);        // ordered by link order
const active = linked.filter((s) => s.enabled);                           // R5
skills: active.map((s) => `### ${s.name} (v${s.version})\n${s.body}`)
```
- Run log: `skills: secret-leakage-gate@v2, lethal-trifecta@v1 (412 tokens)` or `skills: none` (crit 20);
  the exact count uses the container's `Tokenizer` (Tiktoken) — the UI badge stays `len/4` (allowed by crit 19,
  no change to the existing trace contract).
- No-LLM path and `trace-builder.ts` keep `skills: null` only when `active` is empty.

### 4.5 Seed (idempotent)
Design catalog so the page is not empty: `pr-quality-rubric` (rubric), `no-then-chains` (convention),
`secret-leakage-gate`, `lethal-trifecta`, `phantom-api-gate` (security, disabled), `test-coverage-nudge` (custom),
each with v1. Linked to the seeded Security Reviewer: `pr-quality-rubric`, `secret-leakage-gate`, `lethal-trifecta`
(matches the design screenshot "3 of 6 enabled").

## 5. Client
### 5.1 Navigation (crit 6, 7)
`src/vendor/ui/nav.ts`: WORKSPACE = Pull Requests; new **SKILLS LAB** = Skills (`/skills`, icon Sparkles, `g s`), Agents (`/agents`).
*(nav.ts is app config, not a primitive — decision D1.)*

### 5.2 Data hooks — `src/lib/hooks/skills.ts`
`useSkills`, `useSkill(id)`, `useSkillVersions(id)`, `useCreateSkill`, `useUpdateSkill`, `useDeleteSkill`,
`useRestoreSkill`, `useImportSkillPreview`, `useAgentSkillLinks(agentId)`, `useSetAgentSkills(agentId)`,
`useAgentSkillCounts`. Keys: `["skills"]`, `["skill",id]`, `["skill-versions",id]`, `["agent-skill-links",agentId]`,
`["agent-skill-counts"]`. Mutations invalidate what they change (incl. `["skills"]` for agent_count).

### 5.3 `/skills` — list (crit 9, 10, 11, 12, 15, 22, 23, 24)
`app/skills/page.tsx` → `_components/SkillsListView/`
- Header "Skills" + **Add Skill ▾**: *Create from scratch* · *Import from file*. Search box (by name).
- Grid of `SkillCard`: icon tinted by type, **name** (mono), **type** pill, **description**, **enabled** `Toggle`
  (does not open the card), **vN**, **N agents**, source label, **Delete** icon.
- Click card → `SkillPreviewPanel` in a **side panel** (`Drawer`, right): rendered body (`Markdown`), meta,
  buttons **Open** (→ `/skills/:id`) and Edit.
- `SkillFormModal` (create): Name*, Description (hint: "Write it as a directive: *Use when…*"), Type select,
  Body markdown* with live `≈N tokens` (len/4). Save → v1.
- `ImportSkillModal`: file input `.md,.zip` → preview (same fields, editable) + list of ignored files +
  warning "Imported skills are untrusted instructions — read the body before saving." → **Save** / Cancel.
- `ConfirmDeleteModal` (shared component in `src/components/confirm-modal/`): title, text, Confirm / Cancel / ×.
- Empty state when there are no skills.

### 5.4 `/skills/[id]` — detail (crit 25–29)
Tabs exactly **Config · Preview · Versioning** (Stats later, HW 8).
- **Config**: same form as create + Enabled toggle; Save (body change → note "Saving creates v{N+1}").
- **Preview**: rendered markdown ("Rendered as the reviewing agent receives it.").
- **Versioning**: list newest first; current = "Current" badge; each older one: **Diff** (line diff vs current
  in a Modal; pure LCS helper in `helpers.ts`) and **Restore** (ConfirmModal → R3).

### 5.5 Agents (crit 32–37, 13, 14, 30, 31)
- `/agents` tiles: name, description, model chip, enabled toggle, **N skills** (from `useAgentSkillCounts`),
  **Delete** → `ConfirmDeleteModal` (replaces `window.confirm`, `AgentCard.tsx:44`).
- `/agents/[id]`: tabs exactly **Config · Skills**.
  - Config (exists): name, description, provider, model, review strategy, system prompt. Fix the
    state-copy effect with `key={agent.id}` (analysis §0.4).
  - **SkillsTab** (new, design screenshot): header "Skills" + badge "{linked} of {total} enabled" + "Filter skills…";
    hint "Order matters — earlier skills appear earlier in the assembled prompt. Drag to reorder.";
    rows for **all** workspace skills: drag handle · **`Toggle`** (enable = link / disable = unlink) · name (mono) · type pill.
    Toggle, not checkbox: the change applies immediately with no Save — switch semantics (NN/g, Material), and it is
    literally what crit 37 asks for (design shows a checkbox; checklist wins).
    Linked rows first, in link order; unlinked after, alphabetical.
    **Drag & drop only on linked rows** (native HTML5 DnD); drop → `POST /agents/:id/skills {skill_ids}`.
    Keyboard reorder for accessibility: focused linked row + `Alt+↑/↓` (DnD alone is mouse-only).
    Optimistic update of the order with rollback + error toast if the request fails.
    Globally disabled skill: row dimmed + "disabled" label (can be linked, won't reach the prompt — R5).

### 5.6 Run trace (crit 19, 20)
`TraceBody` skills block: header "Skills — enabled skill bodies" + badge **≈N tokens** = `ceil(skillsText.length / 4)`
of this block only; inside, one sub-block per `### name (vN)` section. No block when the run had no active skills.

### 5.7 i18n
All new strings in `messages/en/skills.json` / `agents.json` (frontend-architecture rule 4).

## 6. Agents & experiment (crit 16–18) — done in the UI in step 9
| Agent | Purpose | Skills (each: directive description + good/bad example) |
|---|---|---|
| **Test Quality Reviewer** | Weak tests in the PR | `untested-branches`, `missing-edge-cases`, `over-mocking`, `flaky-tests` |
| **API Contract Reviewer** | Breaking API changes | `breaking-change`, `response-schema`, `semver-discipline`, `deprecation-policy` |
Prepared as files in `docs/agent-skills/<agent>/*.md` (+ system prompts in `docs/agent-prompts/`);
**at least one imported** through Import (crit 16), the rest created in the form.
Experiment: (a) PR with a happy-path-only test, (b) PR that renames a route / response field → run each
agent **without** skills, then **with** skills; compare findings and the trace skills block.

## 7. Acceptance → criteria map
| Crit | Covered by |
|---|---|
| 6–7 | §5.1, existing agents grid |
| 8 | §4.2 CRUD (integration test hits Postgres) |
| 9–12, 15, 22–24 | §5.3 |
| 13, 14, 30, 31, 37 | §5.5 SkillsTab + §4.4 order |
| 16–18 | §6 |
| 19–20 | §4.4 log + §5.6 |
| 25–29 | §5.4 |
| 32–36 | §5.5 |

## 8. Tests
- **server unit:** import helpers (md frontmatter, zip with `SKILL.md` + `run.sh` → ignored, `..` path rejected,
  > 5 MB rejected), version rules R2/R3, run-executor passes only enabled linked skills in order (mock LLM).
- **server integration** (`skills.it.test.ts`): CRUD really in Postgres (create via API → row in DB; delete row in
  DB → GET doesn't return it), PUT body → v2 row, restore, cross-workspace link → 404.
- **client:** SkillCard, SkillsTab (filter, drag only linked, reorder payload), ConfirmDeleteModal, Versioning Diff/Restore,
  line-diff helper.
- **reviewer-core:** unchanged → regression `npm test`.
- Manual: Chrome walk through crit 6–37; `/pr-self-review` on the mixed diff (crit 21).

## 9. Delivery plan (step 8)
1. Contracts + server module + agents fixes + run-executor + seed (server).
2. Client hooks + Skills pages + SkillsTab + modals + trace badge (client) — parallel with 1 after contracts land.
3. Docs: skill files + agent prompts for step 9.
4. Integration: typecheck + tests in every package, manual check, `/pr-self-review`, `/engineering-insights`.

## 10. Decisions (2026-12-01)
Principle: our own workflow built on best practices, and every checklist criterion covered.
The reference branch `origin/lesson-2-lab/skills` was compared: it misses crit 10 (no side panel), 11 (no
"create"), 19 (no token badge), 24/34 (`window.confirm`) — so the **checklist, not the reference, is the target**.
- **D1.** `src/vendor/ui/nav.ts` is app config, not a primitive → `frontend-architecture` v1.0.1 narrows the
  vendor rule to `src/vendor/ui/primitives/` and `kit/`.
- **D2.** Card click → side panel; panel **Open** → `/skills/:id` (covers crit 10 and 25).
- **D3.** Agent Skills tab uses `Toggle` (crit 37, switch semantics), keyboard reorder, optimistic order update.
- **D4.** Seed the 6 design skills (+3 links on Security Reviewer). Test Quality / API Contract agents are created
  in the UI (step 9) — clean experiment, live import for crit 16.
- **D5.** Experiment PRs in the fork `maksimvoevodskij81/dev-digest` on throwaway branches, only after explicit go-ahead.
