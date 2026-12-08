# server insights

Append-only. Each entry: date, what, evidence (file:line). Only what is not obvious from the code.

## What Works

## What Doesn't Work
- 2026-12-08 · Do not use a reasoning model (e.g. `deepseek/deepseek-v4-flash`) for a capped structured call: its hidden reasoning tokens count against `max_tokens`, the JSON gets cut at the 2 000 cap and a repair request follows (brief: attempts 2). Pick a non-reasoning model in Settings (`openai/gpt-4.1-mini` -> attempts 1) · evidence: specs/2026-12-08-pr-brief/demo.md, server/src/modules/brief/service.ts (generate)
- 2026-12-08 · Do not trust the HW text that the blast facade already drops the declaring file and caps per symbol: the persistent path did neither (global `slice(0, MAX_CALLERS_PER_SYMBOL)`); fixed in ab7e6c1, the course reference branch still has it · evidence: server/src/modules/repo-intel/service.ts (tryPersistentBlast)
- 2026-12-02 · PRs synced by `POST /repos/:id/poll` have NO `pr_files` until `GET /pulls/:id` runs (the PR page backfills them); a review started before that gets an empty "Diff to review" and returns 0 findings with "approve" — open the PR (or GET it) before reviewing freshly synced PRs · evidence: server/src/modules/reviews/diff-loader.ts:30 (diffFromPrFiles), docs/lab2/experiment.md
- 2026-12-02 · `getConventionSamples(repo, 12)` concentrated all 12 picks in `server/src/platform/*` on this repo (rank favours highly-imported infra files), so extracted conventions are server-only and generic; better coverage needs per-directory sampling (HW stretch "more, better findings") · evidence: server/src/modules/repo-intel/service.ts:630, convention_scans for maksimvoevodskij81/dev-digest
- 2026-12-02 · A route-level Zod/contract size limit is not enough for big bodies: the app-wide Fastify `bodyLimit` is 1 MB, so `POST /skills/import` returned 413 for ~900 KB before validation ran; large-upload routes need their own `bodyLimit` option · evidence: server/src/app.ts:50, server/src/modules/skills/routes.ts:40 (SKILL_IMPORT_BODY_LIMIT)
- 2026-11-24 · Editing `~/.devdigest/secrets.json` by hand does nothing until the API restarts: the secrets file is read once and cached, and `tsx watch` does not watch it; restart `pnpm dev` after a manual edit · evidence: server/src/adapters/secrets/local.ts:25 (load)

## Codebase Patterns
- 2026-12-08 · A PR's blast map is empty until its `pr_files` exist: after `POST /repos/:id/poll` open `GET /pulls/:id` once (the PR page does this) before calling `GET /pulls/:id/blast` · evidence: server/src/modules/blast/service.ts (BlastService.get)
- 2026-12-08 · The endpoint extractor only records `app.get('/path'` when method and path are on ONE line, so multi-line route files (`smart-diff/routes.ts`, `reviews/routes.ts`) have no endpoint facts and blast shows 0 endpoints for their callers; pick a demo helper whose caller has single-line routes (`settings/helpers.ts` → `settings/routes.ts`) · evidence: server/src/adapters/codeindex/extract.ts:186
- 2026-11-24 · Run cost already exists in reviewer-core: `ReviewOutcome.costUsd` is OpenRouter's real `usage.cost`, falling back to the `pricing.ts` estimate; read it from the outcome, never recompute from tokens (a real run was $0.00062 vs $0.00096 estimated) · evidence: reviewer-core/src/llm/openrouter.ts:97 (usage.cost), server/src/modules/reviews/run-executor.ts:213

## Tool & Library Notes
- 2026-12-08 · `ValidationError` is always HTTP 422 here, never 400 - write acceptance checks and tests for 422 · evidence: server/src/platform/errors.ts:27 (ValidationError)
- 2026-12-02 · drizzle 0.45 wraps postgres-js errors: the pg code (e.g. `23505` unique violation) is on `err.cause`, not `err` — check both (`isUniqueViolation`) · evidence: server/src/platform/db-errors.ts
- 2026-12-02 · `deepseek/deepseek-v4-flash` returns confidence 1.0 for most convention candidates and ~20% of its evidence snippets are not verbatim from the file — the code-side evidence gate is what keeps them out (3 of 15 dropped on a re-scan) · evidence: server/src/modules/conventions/helpers.ts (evidence gate), convention_scans.dropped_count
- 2026-12-02 · fflate `unzipSync` inflates into a buffer of the entry's declared `originalSize` (no resize), so the zip-bomb guard on `originalSize` holds only because of that library detail; with `filter` only the chosen entry is decompressed · evidence: server/src/modules/skills/helpers.ts:195 (decodeUpload)

## Decisions
- 2026-12-02 · Skill import from a local file is stored with `source: 'imported_url'` (UI label "Imported"): the `skill_source` enum has no file value and a new one needs a migration; crit 16 only needs "imported" provenance · evidence: server/src/db/schema/skills.ts (skillSource), docs/lab2/skills-spec.md R7
- 2026-12-02 · Seed links demo skills to the Security Reviewer only when the catalog is first inserted — re-seeding must not restore links the user removed · evidence: server/src/db/seed.ts:228
- 2026-11-24 · PR list COST = the latest review, not the latest run and not the sum: "Run all agents" starts several runs within seconds and there is no batch id, so priced runs within 2 min of the newest count as one review (lab: "$ of the last run") · evidence: server/src/modules/pulls/run-cost.ts:9 (latestReviewCost)
- 2026-12-02 · Smart Diff classifier matches `dist/` and `build/` at ANY depth, not only at the root as the HW globs read: each package builds into its own folder, and `server/dist/index.js` would otherwise fall into wiring via the barrel rule (test-writer caught it with `it.fails`) · evidence: server/src/modules/smart-diff/constants.ts:23 (CLASSIFY_RULES)
- 2026-12-02 · Smart Diff counts findings from the LATEST review per `agentId` only (older re-runs would double-count); the same rule is duplicated on purpose in client `selectLatestFindings` — change both together · evidence: server/src/modules/smart-diff/helpers.ts:13 (selectLatestReviews)
- 2026-11-25 · supersedes: 2026-11-24 · PR list COST = the SUM of all priced runs of the PR; the mentor rejected "latest review" and showed the reference (two $0.038 runs → $0.076). When the slide text and the mentor's demo disagree, the demo is what gets graded · evidence: server/src/modules/pulls/routes.ts (costByPr, sum over agent_runs.cost_usd)

## Recurring Errors & Fixes
- 2026-12-08 · `reviews.it.test.ts > finding actions: accept, dismiss` failed once inside the full `.it.test` run (load) and passed alone and on re-run - re-run before chasing it · evidence: server/test/reviews.it.test.ts
- 2026-12-02 · On Windows `pnpm db:seed` / `pnpm db:migrate` exited 0 and did NOTHING: the CLI check compared `import.meta.url` (`file:///C:/…`) with `` `file://${process.argv[1]}` `` (`file://C:\…`); fixed with `pathToFileURL(process.argv[1]).href` — reuse that for any new CLI entrypoint · evidence: server/src/db/seed.ts:265, server/src/db/migrate.ts:38
- 2026-12-02 · `pnpm exec vitest run .it.test` on Windows silently SKIPS most files: with file parallelism several `dockerAvailable()` probes time out at 5 s and their describe blocks become `describe.skip`; run `pnpm exec vitest run .it.test --no-file-parallelism` (39/39 then) · evidence: server/test/helpers/pg.ts (dockerAvailable)
- 2026-12-02 · 8 unit tests fail on Windows on clean main too (`git-adapter-safety`, `indexer-pipeline`: fixtures assume `/` paths and LF); not a regression — compare against main before chasing them · evidence: server/test/indexer-pipeline.test.ts, server/test/git-adapter-safety.test.ts
- 2026-11-24 · `*.it.test.ts` fails with "Could not find a working container runtime strategy" although `docker` works: Docker here is Colima, with no /var/run/docker.sock. Run with `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run .it.test` · evidence: server/test/helpers/pg.ts:36 (PostgreSqlContainer)

## Session Notes
- 2026-12-08 · L05 Project Context + PR Brief via SDD (spec-creator -> implementation-planner -> /run-plan -> reviewers) · appended 4 entries (reasoning model vs output cap, 422, flaky reviews IT, Anthropic repair turn); unit 615/615, integration 76/76
- 2026-12-08 · L04 HW Blast Radius (facade fix, contract, mapper, route) via planner → implementers → reviewers · appended 3 entries (single-line endpoint regex, facade gaps vs HW text, pr_files before blast); unit 433/433
- 2026-11-24 · L01 Run Cost Badge (cost_usd on agent_runs, migration 0010, cost in runs + PR list routes) · appended 4 entries (secrets cache, reviewer-core costUsd, latest-review decision, Colima testcontainers); unit 179/179, integration 29/29
- 2026-12-02 · L02 Skills (module, versions, import, agent links, run injection, seed) + pr-self-review fixes · appended 7 entries (body limit, fflate guard, Windows CLI entrypoint, it-test parallelism, legacy Windows failures, import source, seed links); unit 188 (+8 legacy), integration 39/39
- 2026-12-02 · HW2 Conventions Extractor (migration 0011, module, evidence gate, skill drafts) · appended 4 entries (pr_files backfill pitfall, sampling concentration, drizzle error cause, model confidence/snippet drift); unit 221 (+8 legacy), integration 47/47
- 2026-12-02 · Fix evidence-gate min-length regex (`/s+/` → `/\s+/`) + regression test · nothing new (plain typo); unit 225 (+8 legacy)
- 2026-12-02 · L03 Intent Layer (module, web fetch, run injection) + Smart Diff (classifier, route) via subagents · appended 2 entries (dist/build depth, latest-review-per-agent duplication); unit 398 (+8 legacy), integration 48/48

## Open Questions
- 2026-12-08 · The Anthropic adapter's no-policy repair turn replays the `tool_use` block without a `tool_result`; the real API likely rejects that. The policy path (brief) replays plain text instead. Fix the old path when Anthropic structured repair is used · evidence: server/src/adapters/llm/anthropic.ts (completeStructured)
- 2026-11-24 · The course branch `lesson-1-lab/run-cost` has its own migration 0010 (`0010_solid_baron_zemo`) for the same column; merging course lab branches into this fork will conflict with our `0010_high_magdalene` — decide before pulling later lab branches · evidence: server/src/db/migrations/0010_high_magdalene.sql:1
