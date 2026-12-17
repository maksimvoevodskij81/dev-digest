# L07 homework summary: two features through a worktree fan-out

Two features, Multi-Agent Review (A) and Export to CI (B), were built in parallel. Each had its own spec, worktree and Claude Code session. They were merged in the order the specs fix: agent-runner, then A, then B.

## Pull requests (maksimvoevodskij81/dev-digest)
| PR | What | Merged |
|---|---|---|
| #18 | agent-runner package (the CI runner), split out first as the homework asks | 1st |
| #19 | Multi-Agent Review (feature A) | 2nd |
| #22 | Export to CI (feature B), rebased on A | 3rd |
| #20, #21 | live test of Export to CI: install PR from the wizard, test PR with an N+1 query | not merged, test only |

Specs and merge order: `specs/2026-12-17-multi-agent-review/spec.md`, `specs/2026-12-17-export-to-ci/spec.md`. Demo: `docs/demos/hw-l07.md` (4 videos, about 3.5 min).

## Real numbers
| | A (devdigest-review) | B (devdigest-ci) |
|---|---|---|
| Subagent runs / max in parallel | 16 / 4 | 16 / 5 |
| Output tokens: subagents + main session | 491.8K + 303K | 665.2K + 475K |
| Cache read: subagents + main session | 25.0M + 56.4M | 46.4M + 101.2M |
| Wall-clock: subagents / whole session | 29 min / 86 min | 55 min / 2 h 35 min |
| Review time: architecture review / plan-verifier | 1.4 min / 11.9 min | 1.9 min / 14.2 min |
| Acceptance criteria | 46/46 PASS | 64/64 (59 by the verifier, AC-58..62 on real Actions) |

B's session time includes waiting for A's merge, the rebase and the live GitHub Actions test.

A's control measurement, same PR, 1 agent vs 3 agents (`measurement.md`): tokens 3.22x, cost 2.86x, wall-clock 7.39x. Wall-clock is not 3x: the agents run in parallel, so the slowest one sets the end, and one agent wrote 8x more output. In sequence the 3 agents would have taken 75 s instead of 38.7 s.

## Conflicts
- Rebase of B on A: only in the files both specs listed as shared. These were the migration journal and snapshot (A kept 0017, B regenerated its migration as 0018), `nav.ts`, `hooks/index.ts`, `modules/index.ts` and the INSIGHTS files. Both sides were kept.
- One hidden conflict: A's PR deleted B's spec and plan (to keep A's PR clean), and the rebase dropped them from B. They were restored unchanged.
- No conflicts in feature code: the two specs gave each feature its own files.

## What CI caught after the local checks were green
1. A: the estimate route read the database before it validated input. Locally a database is always running, so the test passed; the CI job without Postgres returned 500. Fixed: validation first.
2. B: shared server mocks imported a file that loads `octokit`. reviewer-core tests use those mocks, and reviewer-core CI has no `octokit`. Fixed: the error class moved to a file with no dependencies.
3. One flaky integration test on main (the trace is saved after the run is marked done). This was already in the code before L07. It passed on re-run and is left for a separate fix.

## Lessons
- A boundary list of shared files in the spec makes the rebase quick: every conflict was in a file we expected.
- Each worktree needs its own Claude session. A guard hook that resolves paths from the project root blocks edits from a session started in another folder.
- Local green is not CI green. The CI jobs install fewer services and packages, and both CI failures came from that difference.
- The verifier uses the most tokens in both runs (40% of A's cache read). Giving it the test results instead of letting it re-run everything is the next saving.
