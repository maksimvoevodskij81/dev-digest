# DevDigest subagents

Project-scoped [Claude Code subagents](https://code.claude.com/docs/en/sub-agents) for building
DevDigest itself (not the in-app review agents; those live in `docs/agent-prompts/`).
Each agent runs in its own context and returns a short, structured report, so the main
session keeps the conclusions, not the file dumps.

Agents are loaded at **session start**: after adding or renaming one, restart Claude Code in
the repo root (`C:\dev-digest\dev-digest`, not the outer folder).

## Flow

```mermaid
flowchart LR
    U[Request] --> M[Main session]
    M -->|unclear facts| R[researcher]
    M --> P[planner]
    P -->|optional| R
    P -->|docs/plans/feature.md| M
    M -->|one task each, disjoint owned paths| I1[implementer T1]
    M --> I2[implementer T2]
    I1 --> M
    I2 --> M
    M -->|optional| T[test-writer]
    T --> M
    M --> A[architecture-reviewer]
    M --> PV[plan-verifier]
    A --> M
    PV --> M
    M -->|optional| D[doc-writer]
    M --> C[Main session commits]
```

1. **researcher** answers fact questions about the repo or the web, with locators.
2. **planner** writes one Development Plan in `docs/plans/<feature>.md`: tasks with owned paths,
   a dependency DAG, skills and measurable acceptance.
3. **implementer**: one instance per task; tasks in the same parallel group run at once.
4. **test-writer** adds missing tests; **architecture-reviewer** and **plan-verifier** run in parallel
   on the diff (structure vs. completeness); **doc-writer** documents what shipped.
5. Only the **main session** commits, after review, and runs `/engineering-insights`.

## Agents

| Agent | Model | Tools | Guard hook | Returns | Call when |
|---|---|---|---|---|---|
| `researcher` | sonnet | Read, Glob, Grep, Bash, WebSearch, WebFetch | `readonly-bash.mjs` (Bash) | Repo/Web report: findings with `path:line` or URL, *Not found* list | You need facts before deciding; never for changes |
| `planner` | opus | Read, Glob, Grep, Bash, Write, Agent | `readonly-bash.mjs` (Bash), `write-scope.mjs --scope=plans` (Write/Edit) | Plan path + 2-4 line summary + parallel groups | A feature, change or fix needs a plan before code |
| `implementer` | sonnet | Read, Glob, Grep, Edit, Write, Bash, Skill | `implementer-guard.mjs` (Write/Edit/Bash) | `## Implementer result`: Changed, Skills applied, Verification, Blocked | Executing ONE task of an approved plan |
| `test-writer` | sonnet | Read, Glob, Grep, Edit, Write, Bash, Skill | `write-scope.mjs --scope=tests` (Write/Edit), `implementer-guard.mjs` (Write/Edit/Bash) | `## Test Writer result`: Changed, Verification, Suspected bugs | Adding/extending server, reviewer-core or client tests |
| `architecture-reviewer` | opus | Read, Glob, Grep, Bash | `readonly-bash.mjs` (Bash) | Findings per rule A1-A9 with `path:line` + PASS/FAIL | After implementation, on a diff/branch: structure check |
| `plan-verifier` | opus | Read, Glob, Grep, Bash | `readonly-bash.mjs --allow-tests` (Bash) | Traceability matrix R/T -> done/partial/missing + PASS/FAIL | After a plan is claimed done: completeness check |
| `doc-writer` | sonnet | Read, Glob, Grep, Write, Edit, Bash, Skill | `write-scope.mjs --scope=docs` (Write/Edit), `readonly-bash.mjs` (Bash) | `## Doc Writer result`: Written, Sources, Grounding gaps | Docs, per-folder AGENTS.md (intent layer), ADRs, diagrams |

Model choice: `opus` where reasoning quality decides the outcome (planning, both reviews), `sonnet` for
bounded execution and research. Agents preload only the skills they always need (`skills:`);
the rest are named in the plan and loaded on demand with `Skill`, to keep startup context small.

## Guardrails

Agent prompts state the rules; **hooks enforce them** (`.claude/hooks/`, wired in each agent's
frontmatter as `PreToolUse`). Every hook command ends in `|| exit 2`, so if Node or the script
is missing, the call is blocked (fail closed). An unreadable hook payload is blocked too.

| Hook | Used by | Blocks |
|---|---|---|
| `readonly-bash.mjs` | researcher, planner, architecture-reviewer, doc-writer; plan-verifier with `--allow-tests` | Any Bash not on a read-only allowlist: redirection, `$(...)`, `rm`/`mv`/`cp`, package managers, `node`, `for`, mutating git (`git -C <dir>` read commands are allowed). `--allow-tests` additionally allows `pnpm/npm typecheck|test` and `pnpm exec vitest run` without `-u`/`--update`/`--outputFile`/`--coverage` |
| `write-scope.mjs --scope=<s>` | planner (`plans`), test-writer (`tests`), doc-writer (`docs`) | Write/Edit outside the scope: `plans` = `docs/plans/**/*.md`; `tests` = `*.test.ts[x]`, `*.it.test.ts`, files in `__tests__/`, `test/`, `fixtures/` of a package; `docs` = `*.md` except `.claude/`, `INSIGHTS.md`, `vendor/`, `node_modules/`, clones. Also `..` traversal, paths outside the repo, a missing/unknown scope |
| `implementer-guard.mjs` | implementer, test-writer | Edits to `server/src/db/migrations/`, lock files, `.env*`, `server/clones/`, `.claude/`, `.git/`, paths outside the repo (vendor/shared edits are allowed; copy sync is checked by `server/test/vendor-shared-sync.test.ts`); Bash `git commit/push/reset/checkout/...`, `pnpm/npm add/install/remove`, `npx`, reading `.env`/`secrets.json`, `rm -r`, shell writes into protected paths (incl. `vendor/shared`: use Edit/Write) |

`guard-utils.mjs` holds the shared parts (payload parsing, path normalisation incl. git-bash
`/c/...` paths on Windows).

Self-tests (run after every hook change):

```sh
node .claude/hooks/readonly-bash.mjs --self-test
node .claude/hooks/write-scope.mjs --self-test
node .claude/hooks/implementer-guard.mjs --self-test
```

These hooks are **defence in depth, not a sandbox**: a determined shell one-liner can still
find a gap (e.g. a script that writes files). They stop the common mistakes and make intent
explicit; review and the main session's commit gate are the final check.

Note: a parent session in `acceptEdits`, `auto` or `bypassPermissions` overrides a subagent's
`permissionMode`, which is why the limits live in `tools` and hooks, not in `permissionMode`.

## Why no `isolation: worktree`

Implementers run in parallel on the **same branch**. Safety comes from the plan: tasks that can
run at the same time never share an owned path (the planner's Red-flags check). This keeps the
setup simple (no worktree merge step, same `node_modules`, same dev DB). If two tasks must touch
one file, the plan makes one depend on the other.

## Adding an agent

1. `.claude/agents/<name>.md` with frontmatter: `name`, a `description` that says *when* to use it
   (add "Use proactively" for auto-delegation), the minimal `tools`, `model`, and `hooks` if it
   has Bash or write access.
2. Reuse a guard hook or add one in `.claude/hooks/` with a `--self-test`; use `|| exit 2`.
3. Body: hard rules, a *Clarify first* block, the method, a fixed output format, a size limit.
4. Restart Claude Code, live-test it with one allowed and one forbidden action, check `git status`.
5. Add a row to the tables above.
