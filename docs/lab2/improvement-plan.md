# Lab 2 — project analysis with the new skills (improvement plan)

Date: 2026-12-01 · Branch: `lab/l02-skills` · Scope: **report only, no refactoring**
(mentor: refactoring the starter is not required for Lab 2 / HW 2).

Rubrics used:
- client — `frontend-architecture` (primary), `react-best-practices`, `next-best-practices`
- server / reviewer-core — `onion-architecture` (primary), `fastify-best-practices`,
  `drizzle-orm-patterns`, `security`

Severity follows each skill's checklist: **CRITICAL** = breaks a hard rule, **WARNING** = should fix,
**INFO** = nice to have. Effort: S (< 1 h) · M (half day) · L (1+ day).
Top items were re-verified by hand in code.

## 0. Do now, as part of the Lab 2 Skills feature
These sit exactly in the code Lab 2 touches, so they get fixed inside the feature work:

| # | Sev | Where | Problem | Fix | Effort |
|---|---|---|---|---|---|
| 0.1 | CRITICAL (security A01) | `server/src/modules/agents/service.ts:148-171` | `setSkills` / `linkSkill` never check that the skill belongs to the workspace; `linkedSkills` then returns the full skill row | Check `skills.workspaceId` in the service, fail with `NotFoundError` | S |
| 0.2 | WARNING | `server/src/modules/agents/repository.ts:229-235` | `setSkills` = delete + insert without a transaction → agent can lose all skills | Service opens `db.transaction`, passes `tx` | S |
| 0.3 | WARNING | `server/src/modules/agents/routes.ts:145-149` | Route does `get` + `skillLinks` + domain check | One service method | S |
| 0.4 | WARNING | `client/.../_components/AgentEditor/_components/ConfigTab/ConfigTab.tsx:29-40` | 9 props copied to state + reset effect with eslint-disable | Render with `key={agent.id}`, drop the effect | S |

## 1. Server (onion-architecture)

### A. Data access / adapters in routes — CRITICAL
| # | Where | Problem | Fix | Effort |
|---|---|---|---|---|
| 1.1 | `modules/pulls/routes.ts` | No service/repository; 17× `container.db`; GitHub sync loop (L47-75), diff backfill rule (L90-113), score/cost aggregation (L127-153), delete+reinsert of files/commits without tx (L207-230), GitHub comment proxy (L283-346) | `PullsRepository` + `PullsService` (sync, detail, comments), DTO mapping in `helpers.ts` | L |
| 1.2 | `modules/polling/routes.ts:22-63` | Repo lookup + `container.github()` + per-PR upsert (copy of pulls) | Reuse `PullsService.syncFromGitHub()` | S (after 1.1) |
| 1.3 | `modules/settings/routes.ts` | `container.db` (L30,53,61) + `container.secrets` (L43,79,101); verify-then-persist logic in route | `SettingsRepository` + `SettingsService.testConnection()` | M |
| 1.4 | `modules/workspace/routes.ts:18-31` | `container.db` + inline DTO mapping | Call a service | S |
| 1.5 | `modules/repo-intel/routes.ts:53` | Route enqueues job and decides 202/degraded | Service method | S |

### B. Workspace scoping — WARNING (security, multi-tenant readiness)
Not exploitable today (single local workspace), breaks once real auth arrives.
| # | Where | Problem | Fix | Effort |
|---|---|---|---|---|
| 1.6 | `reviews/routes.ts:114-118` → `run.repo.ts:95` | Cancel any run by id | Add `workspaceId` to WHERE | S |
| 1.7 | `reviews/routes.ts:121-126`, SSE `:48-92`, `run.repo.ts:188` | Trace / events read by runId only | Join `agent_runs.workspace_id` | S |
| 1.8 | `repo-intel/routes.ts:38-55`, `repo-intel/repository.ts` | `workspaceId` never compared to repo | Ownership check via `ReposRepository.getById(ws,id)` | S |
| 1.9 | several repo methods (`getRepo`, `reviewsForPull`, `listVersions`…) | Child-id-only queries rely on caller | Pass `workspaceId` down | M |

### C. Multi-table writes without a transaction — WARNING
No `db.transaction(` anywhere in `modules/` or `platform/`.
| # | Where | Effort |
|---|---|---|
| 1.10 | `agents/repository.ts:85-145` — agent insert/update + version snapshot | S |
| 1.11 | `reviews/run-executor.ts:218-254` — review + findings + markReviewed + completeRun | M |
| 1.12 | `reviews/repository/run.repo.ts:84-90` — delete reviews then run | S |
| 1.13 | `repo-intel/repository.ts:246-385` — chunked delete+insert during reindex | M |

### D. Modules importing adapters — CRITICAL
| # | Where | Fix | Effort |
|---|---|---|---|
| 1.14 | `repo-intel/service.ts:22-28`, `repo-intel/pipeline/{full,incremental,repo-map}.ts`, `reviews/diff-loader.ts:3` | Expose parsers as ports on the Container, or move pure parsers to `platform/` | M |

### E. HTTP in services / rules in repositories
| # | Sev | Where | Fix | Effort |
|---|---|---|---|---|
| 1.15 | CRITICAL | `repos/service.ts:54`, `reviews/service.ts:56`, `reviews/findings.ts:32` throw `AppError(…, 400)` | Use `ValidationError` | S |
| 1.16 | WARNING | `agents/repository.ts:91-122` (version-bump decision, defaults), `repo-intel/repository.ts:372` (fact filter) | Move rules to service | M |

### F. Size, N+1, errors, ports
| # | Sev | Where | Fix | Effort |
|---|---|---|---|---|
| 1.17 | WARNING (security A02) | `app.ts:174-177` returns raw `err.message` on 500 | Generic message unless `AppError` or dev | S |
| 1.18 | WARNING | `DepGraph`/`Tokenizer` ports live in `adapters/`, no mocks; AstGrep/codeindex have no port | Ports in shared contract file + mocks | S |
| 1.19 | INFO | N+1: `reviews/service.ts:165-169`, per-PR upserts, per-key settings upsert | `inArray` / batch upsert | S |
| 1.20 | INFO | Large mixed files: `repo-intel/service.ts` (765), `repo-intel/repository.ts` (618), `run-executor.ts` (434) | Extract digest/trace builders to helpers | M |
| 1.21 | INFO | `reviews/routes.ts:32` parses body by hand | `schema.body` | S |
| 1.22 | INFO | `reviewer-core/src/llm/openrouter.ts` (openai SDK + fetch) in the "pure" engine | Document as intentional CI adapter or move out | S |

## 2. Client (frontend-architecture)

### A. Hard-coded UI strings — CRITICAL (rule 4)
| # | Where | Effort |
|---|---|---|
| 2.1 | `app/onboarding/_components/AddRepoView/AddRepoView.tsx` — no `useTranslations` at all | S |
| 2.2 | `.../pulls/[number]/_components/FindingsTab/FindingsTab.tsx` — no `t()`; hand-made plurals | S |
| 2.3 | `.../PrDetailHeader/PrDetailHeader.tsx:76-118`, `.../ReviewRunAccordion/ReviewRunAccordion.tsx:97-125` | S |
| 2.4 | Pages: `pulls/[number]/page.tsx:85,115-116,153`, `agents/[id]/page.tsx:35-112`, `app/page.tsx:21-42` | S |
| 2.5 | Small: `DiffTab.tsx`, `OverviewTab.tsx:16`, `AgentCard.tsx:44-48`, `CodeLine.tsx:49-50`, `app-shell/helpers.ts:12`, `lib/toast.tsx:117`, `lib/providers.tsx:18` | S |

### B. Thin pages — WARNING (rule 2)
| # | Where | Fix | Effort |
|---|---|---|---|
| 2.6 | `pulls/[number]/page.tsx` (186 lines, 7 hooks, direct `queryClient` invalidation, `window.confirm`) | `PrDetailView` + `usePrDetail`; invalidations into `lib/hooks/reviews.ts` | M |
| 2.7 | `pulls/page.tsx` (filter/sort/count logic) | `PullsView` + `filterAndSortPulls` in helpers with test | M |
| 2.8 | `agents/[id]/page.tsx` (layout + inline styles) | `AgentEditorView` + `styles.ts` | M |
| 2.9 | `app/page.tsx` (redirect effect + UI) | `HomeView` | S |

### C. Bugs found on the way (react-best-practices)
| # | Sev | Where | Problem | Fix | Effort |
|---|---|---|---|---|---|
| 2.10 | WARNING (bug) | `RunStatus.tsx:21-26` | `wasRunning` never reset + inline `onDone` → refetch fires on every parent re-render after a run | Reset ref on transition / keep `onDone` in a ref | S |
| 2.11 | WARNING (bug) | `DiffTab.tsx:36-38` + `providers.tsx:41` | Double error toast | Drop local `notify.error` | S |
| 2.12 | INFO | `FindingsTab.tsx:52-64`, `PrDetailHeader.tsx:31-37`, `page.tsx:72-75` | Useless `useCallback`; `useMemo` deps read `runs` but list `[reviews]` | Remove / fix deps | S |

### D. Anatomy, placement, duplication — WARNING
| # | Where | Fix | Effort |
|---|---|---|---|
| 2.13 | `RunHistory/` has no `index.ts`; `FindingsTab.tsx:6` imports inner file | Add `index.ts` | S |
| 2.14 | ~25 components without tests (AddRepoView, FindingsTab, PrDetailHeader, ReviewRunAccordion, DiffTab, PRRow, RunTraceDrawer children, diff-viewer parts…) | Start with ReviewRunAccordion, FindingsTab, `pulls/helpers` | L |
| 2.15 | `components/diff-viewer`, `components/page-shell` — single consumer | Colocate under the route or document why shared | M |
| 2.16 | `components/showcase` (259 lines), `components/mermaid-diagram` — unused | Delete or add route | S |
| 2.17 | `formatWhen` duplicated (`ReviewRunAccordion.tsx:21`, `CommentCard.tsx:11`); two `formatTokens`; `eventsToLog` duplicated in `RunStatus.tsx` | `lib/format-date.ts`, reuse run-cost-badge format, promote `eventsToLog` | S |
| 2.18 | INFO | Mixed deep relative imports vs `@/` | Standardise on `@/lib/hooks` | S |
| 2.19 | INFO (next) | No `error.tsx` / `not-found.tsx` in `src/app`; `OverviewTab` has no empty state | Root `error.tsx` with `ErrorState` + `not-found.tsx` | S |

## 3. What is already good
- **Server:** `agents` and `repos` follow the onion pattern (thin route → service → workspace-scoped repository);
  clone URL is rebuilt and re-validated, test-connection redacts keys and persists only after a check;
  helmet, CORS allowlist, Origin check, rate limits, central error handler; static module registry;
  7 main ports have mocks.
- **Client:** zero `fetch`/`api.*` in components (all data via `lib/hooks` → `lib/api.ts`);
  shared React Query keys; agents/settings/onboarding pages are thin; FindingsPanel, FindingCard,
  VerdictBanner, RunHistory, run-cost-badge are fully translated with colocated tests;
  URL state in search params; loading/error/empty states on PR list & detail.

## 3b. Deferred from the Lab 2 `pr-self-review` (2026-12-02)
W1–W7 of that review were fixed before the PR; these were consciously deferred:

| # | Sev | Where | Problem | Fix | Effort |
|---|---|---|---|---|---|
| L2.1 (W8) | WARNING | `skills(workspace_id, name)` | Name uniqueness is check-then-insert; concurrent creates/renames can duplicate | New migration with a unique index; map pg `23505` → `ValidationError` | M |
| L2.2 (W9) | WARNING | `client/src/app/agents/[id]/page.tsx` | Fat page (pre-existing) got more orchestration | `AgentEditorView` + thin page | M |
| L2.3 | INFO | `skills/helpers.ts` zip import | Decompressed-size guard relies on fflate's fixed output buffer | Assert `data.length` after inflate + test for an oversized declared entry; normalise `\` → `/` once | S |
| L2.4 | INFO | `run-executor.ts` | Imported (non-manual) skill bodies go into the prompt unwrapped | Wrap non-`manual` bodies in the untrusted delimiter, or document the trust decision | S |
| L2.5 | INFO | `client/src/app/skills/[id]/page.tsx` | `"use client"` only for `useParams` | Server page that awaits `params` and renders `<SkillEditor id>` | S |
| L2.6 | INFO | `components/confirm-modal` | `ConfirmDeleteModal` is also used for Restore | Rename to `ConfirmModal` (keep alias) | S |
| L2.7 | INFO | `SkillsTab` | "Moved X to N" is announced before the save succeeds | Announce on success / announce rollback on error | S |
| L2.8 | INFO | `pr-self-review/gate.md` | On Windows 8 legacy unit tests always fail → gate is always red | Baseline of known failures per platform | S |

## 3c. Conventions Extractor — observed on a real scan (2026-12-02)
| # | Sev | Where | Observation | Idea | Effort |
|---|---|---|---|---|---|
| C.1 | INFO | `repo-intel getConventionSamples` | All 12 ranked samples came from `server/src/platform/*`; client code never sampled | Per-top-level-directory quota (e.g. 4 server, 4 client, 2 reviewer-core) + several examples per rule | M |
| C.2 | INFO | model output | Confidence ≈ 1.0 for almost everything; several generic rules (PascalCase/camelCase) | Ask for "evidence count" and derive confidence from it in code; prompt to skip language-default rules | S |
| C.3 | INFO | re-scan dedupe | Paraphrased duplicates of accepted rules pass the exact-normalised check | Embedding / token-set similarity (≥ 0.8) against kept rules | S |
| C.4 | WARNING | PR sync (`/poll`) | PRs synced without `pr_files` → empty diff → 0-finding review | Backfill files on sync, or block review until files are loaded | S |

## 4. Suggested order (after Lab 2 / HW 2, if time allows)
1. Section 0 — inside the Skills feature (Lab 2).
2. Quick S-wins: 1.15, 1.17, 2.10, 2.11, 2.13, 2.17.
3. i18n sweep 2.1–2.5 (one PR).
4. Workspace scoping 1.6–1.9 + transactions 1.10–1.13.
5. Big refactors: 1.1–1.4 (pulls/settings services), 1.14, 2.6–2.8.
