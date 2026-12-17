# Export to CI on real GitHub Actions (T15)

Date: 2026-12-17. Repo: `maksimvoevodskij81/dev-digest`. Agent: Performance Reviewer (`deepseek/deepseek-v4-flash` on OpenRouter, "Fail CI on" = critical, post mode `github_review`).

| Step | Result |
|---|---|
| Install PR, opened by the wizard | https://github.com/maksimvoevodskij81/dev-digest/pull/20, 5 files, `main` unchanged |
| Install PR run | https://github.com/maksimvoevodskij81/dev-digest/actions/runs/50081324198, green, review skipped because the runner is not on the base commit |
| Test PR | https://github.com/maksimvoevodskij81/dev-digest/pull/21 |
| Red run, commit `883f583` (N+1 query) | https://github.com/maksimvoevodskij81/dev-digest/actions/runs/50081716857, 1 critical finding, review with an inline comment, merge state `BLOCKED` |
| Green run, commit `88ea77b` (one joined query) | https://github.com/maksimvoevodskij81/dev-digest/actions/runs/50082074455, 0 findings, merge state `CLEAN` |
| CI Runs page after Refresh | Both runs with repo, PR #21, commit, cost and a link to the Actions run. The next Refresh added 0 runs |

## Criteria

| AC | Status | Note |
|---|---|---|
| AC-59 | done, with one difference | The install PR was not merged into `main`. The test PR used `devdigest/ci` as its base, so the runner was on the base commit, as it would be after a merge |
| AC-60 | done | The check was required by a temporary ruleset on `devdigest/ci`, removed after the test |
| AC-61 | done | 0 matches in the log and the artifact |
| AC-62 | done | The studio does not know PR #21, so the drawer links to GitHub |

## Secret search

Number of matches for the local key and token values, and for the prefixes `sk-or-`, `sk-ant-`, `github_pat_`, `ghp_` and `ghs_`:

| Place | Matches |
|---|---|
| Red run log | 0 |
| Green run log | 0 |
| `devdigest-result.json` of the red run | 0 |
| API server log | 0 |
| Stored runs, traces and installation | 0 |
| `GET /ci/runs` response | 0 |

The value of the Actions secret cannot be read, so it was searched by prefix. GitHub shows it as `***` in the log.

## Timings

One sample each, from a local machine.

| Item | Time | Limit |
|---|---|---|
| NF-2, open the install PR | 7.4 s | 15 s |
| NF-3, Refresh with one new run, including GitHub calls and the download | 3.3 s and 3.8 s | 3 s without the download |
| Refresh with no new run | 1.8 s | |
| Actions job, red and green | 39 s and 30 s | 10 min |

NF-3 was not measured on its own. A new run adds about 2 s to a Refresh, and that includes the download.

## Found during the test

- The studio token needs Contents, Pull requests and Workflows with write access, and Actions with read access. With a read-only token the wizard shows a 403 and writes nothing, but it does not name the missing permissions.
- After the green run, GitHub still shows "Changes requested" from the first review. If a repo also requires an approving review, someone has to dismiss the old one.
- No run had only warnings. That case is covered by unit tests.
