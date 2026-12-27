# Mason cockpit (flow-engine UI in DevDigest) - Spec
Status: approved          Date: 2026-12-19          Source: owner request + decisions (caller brief, 2026-12-19); flow-engine README, `src/contracts/explain.ts`, `src/cli.ts`; DevDigest `server/src/modules/reviews/routes.ts`, `repos/routes.ts`, `pulls/routes.ts`

## Problem & goals
Mason (the flow-engine robot) takes a Jira ticket to a PR. Today the owner drives it only in a terminal
(`/mason`, `flow-engine inbox|explain|approve|run`). DevDigest already is the owner's studio for PRs,
findings and evals. The owner wants one place to see all Mason tickets, answer its decision inbox, and
have Mason's judgement of DevDigest findings feed DevDigest learning, without merging the two codebases.

- G1 Show every Mason ticket (stage, state, cost) and one ticket's detail in DevDigest (read-only, phase 1).
- G2 Let the owner answer Mason's decisions (approve / reject) in DevDigest and continue the ticket (phase 2).
- G3 Keep Mason the single writer: ticket data stays in `FLOW_HOME`; DevDigest holds none of it.
- G4 Learning is not duplicated: DevDigest owns triage, evals and precision; Mason sends its verdicts to DevDigest.
- G5 Make Mason's DevDigest gate review the real diff: the PR is synced before the gate runs.
- G6 Fail loudly and safely: a missing CLI, missing home, timeout, bad JSON or a double click never corrupts state or leaks secrets.
- G7 One triage place for every review finding: bot and people comments (Copilot, Aikido, colleagues) are imported as findings with a source label, automatically, read-only toward GitHub, and shown by source on the PR overview.

## Non-goals
- Merging flow-engine code into DevDigest, or a second copy of ticket state, trace, inbox or plan in the DevDigest DB or repo.
- Any write to `FLOW_HOME` files by DevDigest (only the Mason CLI writes).
- Other Mason commands in the UI (`replan`, `abandon`, `unblock`, `unmerge`, `adopt-pr`, `ac-manual`, `triage`, `send-back`, `resume`, `tick`, `clean`, `eval`, `doctor`). They are shown as a copyable terminal command only (AC-20). Reject with `--note` is also terminal-only.
- Starting a new ticket from the UI, Jira access from DevDigest, or showing Jira comments.
- Posting, replying to, reacting to or resolving any GitHub comment from DevDigest because of an external finding; importing PR-level (issue) comments or review summary text (only inline review comments are imported); running an LLM on external comments; automatic rule extraction into skills (only a draft the owner edits, AC-71); importing PR-author comments or thread replies (AC-55a).
- A second triage, eval or precision store in Mason or in the cockpit (Mason's `stats gates` stays Mason's own).
- Multi-user access control for the cockpit (DevDigest is local-first, one owner).
- Remote Mason (the CLI runs on the same machine as the DevDigest server).
- Future (spec only, not built here): DevDigest as the single registry of skills for Mason roles (refine, spec, plan, coder, review...), and shared eval cases that Mason runs with its own runner. See *Future*.

## User stories
- US-1 As the owner I can open a board of all Mason tickets with stage, state and cost so that I see what needs me at a glance.
- US-2 As the owner I can open one ticket and see its children, PRs, open decisions, tokens, traps and the next safe command so that I understand it without the terminal.
- US-3 As the owner I can see all open Mason decisions in one inbox so that I do not poll tickets one by one.
- US-4 As the owner I can approve or reject a decision in DevDigest and let Mason continue the ticket so that I do not switch to the terminal.
- US-5 As the owner I get a clear message when Mason is not installed, its home is missing, a command times out or another run holds the ticket so that I know what to fix.
- US-6 As the owner I want Mason's verdict on a DevDigest finding (relevant / not relevant) recorded in DevDigest so that DevDigest triage and evals learn from it.
- US-7 As the owner I want Mason's DevDigest gate to review the current PR diff, not an empty one, so that the gate is meaningful.
- US-8 As the owner I can trust that the cockpit never exposes secrets and starts Mason work only after my own Approve or Reject click.
- US-9 As the owner I can see Copilot, Aikido and colleagues' review comments of a PR as findings in DevDigest, with their source, imported automatically, so that triage and learning (eval cases) happen in one place, and Mason's verdicts reach them too.
- US-10 As the owner I can see on the PR overview finding cards per source (DevDigest agents, Copilot, Aikido, people) and mark them relevant / not relevant, turn them into an eval case or a skill note, so that I triage the full picture on one screen.

## Acceptance criteria (EARS)
Terms: *Mason CLI* = the flow-engine executable run as a subprocess. *FLOW_HOME* = Mason's data folder
(env `FLOW_HOME`, default `~/flow`). *Key* = ticket key like `ABC-123`. *Item* = an inbox decision with an id.
*Cockpit* = the new DevDigest server module plus its client pages.

Phase 1 - read-only board and ticket page
- AC-1 When the owner opens the Mason board, the cockpit shall list every ticket known to the Mason CLI with key, kind, stage, park reason (if any), number of open items, token usage and cost in USD, all taken from `status --json` (AC-42). (US-1)
- AC-2 The board shall have two tabs, Active (tickets whose stage is not `done`) and Archive (tickets in stage `done` plus old-flow folders); Active shall filter tickets by whether they need the owner (open items > 0 or parked), and each tab shall show its own empty state. The sidebar MASON section shall have the items Tickets (`/mason`) and Inbox (`/mason/inbox`). (US-1) (changed 2026-12-20, owner)
- AC-3 When the owner opens a ticket, the cockpit shall show the output of `explain <KEY> --json` (schema `explain.v1`): stage and stage list, park, children (id, repo, title, status, PR number, depends on), open items (id, kind, child, title, created at, files, choices, depth), decided-not-handled ids, tokens, traps and the next command with its `paid` flag. (US-2)
- AC-4 The cockpit shall run the Mason CLI only as a subprocess with an argument list (no shell string), and only the allowlisted subcommands `status`, `inbox`, `explain`, `board`, `approve`, `run`. (US-8)
- AC-5 The cockpit shall accept a ticket key only if it matches `^[A-Z]+-\d+$` and an item id only if it matches the CLI's id format (letters, digits, `-`; max 40 chars), and shall refuse any other value with a validation error before any process starts. (US-8)
- AC-6 The cockpit shall start the CLI with an allowlisted environment only: `PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`, `LC_*`, `TMPDIR`, `TERM`, `REPOS_ROOT` and `FLOW_*` except `FLOW_DRY_RUN`, taken from the server's environment, plus `FLOW_HOME` when configured; no `*_API_KEY`, `*_TOKEN`, `DATABASE_URL` or any other variable, and nothing from the DevDigest secrets store. (US-8) (changed 2026-12-20, owner: the server env holds the work Anthropic key and other provider keys, and flow-engine refuses builds when it sees `ANTHROPIC_API_KEY`)
- AC-7 The cockpit shall keep no copy of ticket, plan, inbox or trace data in the DevDigest database, repo or files; every response is built from a fresh CLI call (short in-memory cache allowed, <= 10 s, never persisted). (G3)
- AC-8 While phase 1 only is enabled, the cockpit shall expose no route that changes Mason state. (US-1, US-2)
- AC-9 The cockpit shall locate the Mason CLI from env `FLOW_ENGINE` only, read once at server start, never from a setting the API can change (changed 2026-12-20, owner: `PUT /settings` has no login, so a DB path would let any local process choose what the server runs) (default `$HOME/flow-engine/bin/flow-engine`, the same default the `/mason` skill uses) and shall show the resolved path (never its environment) on the error state. (US-5)
- AC-10 While a board or ticket page is visible, the client shall refresh it every 30 s and on a manual refresh, with at most one request in flight per view. (US-1)

Errors and limits (all phases)
- AC-11 If the Mason CLI file does not exist or is not executable, then the cockpit shall return error code `MASON_NOT_INSTALLED` and the page shall show how to set the CLI path; it shall not crash the server. (US-5)
- AC-12 If `FLOW_HOME` does not exist, then the cockpit shall return error code `MASON_HOME_MISSING` naming the folder, and the board shall show that state, not an empty list. (US-5)
- AC-13 If a read command (`status`, `inbox`, `explain`) runs longer than 15 s, then the cockpit shall kill the process group, return `MASON_TIMEOUT` and show a retry action. (US-5)
- AC-14 If the CLI prints output that is not valid JSON, or JSON that fails the contract schema, or an `explain` whose `schema` is not `explain.v1`, then the cockpit shall return `MASON_BAD_OUTPUT` (or `MASON_UNSUPPORTED_SCHEMA` for a schema value), show a short redacted excerpt (<= 300 chars), and shall not render partial data. (US-5)
- AC-15 If the CLI exits with code 2 for an unknown ticket, then the cockpit shall return not found (404) for that key. If it exits with code 3 (ticket locked by another run or state write busy), then the cockpit shall return `MASON_BUSY` (409) and the page shall say another run holds the ticket. Any other non-zero exit shall return `MASON_CLI_ERROR` with the redacted stderr tail (<= 300 chars). (US-5)
- AC-16 The cockpit shall cap captured CLI output at 4 MiB per call and fail with `MASON_BAD_OUTPUT` when exceeded. (G6)
- AC-17 The cockpit shall render every CLI-provided string (ticket titles, item titles, file names, traps, errors) as plain text, never as HTML or Markdown that can run script or load resources. (US-8)
- AC-18 The cockpit shall redact tokens, keys and e-mail-like secrets from every CLI string it logs or returns, and shall never write a secret to logs, responses or errors. (US-8)

Phase 2 - decision inbox and actions
- AC-19 When the owner opens the inbox, the cockpit shall list all open items of all tickets (id, ticket, kind, title, files, choices, depth, created at), newest first, with a link to the ticket page. (US-3)
- AC-20 Where an item lists the choice `approve` or `reject`, the UI shall offer Approve and Reject buttons; for every other choice the UI shall show the exact terminal command to copy and shall not run it. (US-4)
- AC-21 When the owner confirms Approve or Reject, the cockpit shall run `approve <id>` (with `--reject` for reject) and return the CLI's result; the UI shall show the ticket's refreshed `explain` afterwards. (US-4)
- AC-22 The UI shall show the traps, the `next.why` and whether the next step is paid (`next.paid`) from `explain` before an action, and a trap of code `RUN_CLOSES_TICKET` shall require a second confirmation (it closes the ticket; this is not a cost check). (US-4, US-8)
- AC-23 When the owner clicks Approve or Reject (one button, owner decision 2026-12-20), the cockpit shall run `approve <id>` (with `--reject` for reject) and, only after that command exited 0, immediately start `run <KEY>` as in AC-24. If the approve or reject fails (any non-zero exit, timeout, closed item), then the cockpit shall start no `run` and shall show the error. There is no separate "Continue" button and no extra confirmation for a paid step; the UI shall show `explain.next.paid` and `next.why` as information before the click (AC-22). (US-4)
- AC-24 When `run <KEY>` is started, the cockpit shall return at once with a job id and state `running`, and the UI shall show running / finished (exit code, redacted stdout/stderr tail <= 2 KB) by polling; the cockpit shall allow at most one `run` or write command per ticket key at a time (in-process guard per key, on top of Mason's own ticket lock, exit 3) and answer `MASON_BUSY` (409) otherwise, so concurrent clicks on one ticket never start two runs. (US-4)
- AC-25 If two approve or reject requests for the same item arrive together or the item is already closed, then the cockpit shall let exactly one reach the CLI, shall return a conflict (409, code `MASON_ITEM_CLOSED` or `MASON_BUSY`) for the other, and shall show the refreshed state. (US-4, G6)
- AC-26 While an action is pending, the UI shall disable that item's buttons. (US-4)
- AC-27 If an action command times out (limit 60 s for `approve`; `run` has no timeout limit but can be cancelled by the owner, which kills the process group), then the cockpit shall report the timeout and the UI shall re-read the ticket before offering a retry, because the command may have finished. (US-5)
- AC-28 The cockpit shall write one audit line to the DevDigest server log for each write command (time, key, item id, action, exit code) and shall not store it in the database. Mason's own trace stays the record of truth. (US-8)
- AC-29 When phase 2 is disabled by its non-secret setting (default: disabled until the owner enables it), the cockpit shall refuse every write route with `MASON_WRITES_DISABLED` (403), except stopping a run that was started here. (US-8)

Learning (Mason -> DevDigest)
- AC-30 When Mason judges a finding of a DevDigest review as relevant, Mason shall call `POST /findings/:id/accept`; when not relevant, `POST /findings/:id/dismiss`. (US-6)
- AC-31 The DevDigest finding routes `POST /findings/:id/accept` and `POST /findings/:id/dismiss` already exist (reviews module); the studio shall keep them unchanged in path, auth context and response (`{ finding }`), and shall answer 404 for an unknown finding or one of another workspace. (US-6)
- AC-32 The DevDigest compact verdict that Mason reads for its gate (MCP `get_findings` / `run_agent_on_pr`) shall include the finding `id` of each finding as an additive field, so that Mason can address a verdict to one finding. (US-6)
- AC-33 If Mason's verdict arrives for a finding that already has the opposite decision, then the studio shall keep the latest decision and shall not create a second record. (Checked 2026-12-19: `setFindingAccepted` / `setFindingDismissed` in server/src/modules/reviews/repository/review.repo.ts already clear the other timestamp, so latest wins on one row.)
- AC-34 The cockpit shall not add a triage, eval or precision store; findings decided through Mason shall feed the same accept/dismiss data that eval-case creation already reads. (G4)

Auto-sync before the Mason gate
- AC-35 Before Mason runs its DevDigest gate for a PR, Mason shall call `POST /repos/:id/refresh` for that repo and make sure the PR exists in DevDigest. (US-7)
- AC-36 The studio shall keep `POST /repos/:id/refresh` returning `{ status: 'refreshing' }` at once (the clone and index work is a background job), so Mason cannot treat that response as "synced". (US-7)
- AC-37 After the refresh call, Mason shall read the PR through `GET /pulls/:id` (the studio syncs changed files from GitHub on this read when a token is configured) and shall treat 0 changed files for a PR that has changes on GitHub as "not synced": retry up to 3 times, 5 s apart, then stop the gate with an inbox item instead of reviewing an empty diff. (US-7)
- AC-38 If the repo is not imported in DevDigest, or the PR is not found there, then Mason shall stop the gate with a clear item naming the missing repo or PR and shall not import repos by itself. Mason resolves ids through the existing routes: `GET /repos` (match `full_name`), then `GET /repos/:id/pulls` (match `number`). (Checked 2026-12-19: a PR appears in that list after `POST /repos/:id/poll` or refresh; PR #26 did.)
- AC-39 While the gate runs, Mason shall use the existing DevDigest per-owner routing (work repo: Anthropic, work token only) unchanged. (US-7)

Security
- AC-40 The cockpit shall run only on the DevDigest server and shall not expose the CLI path, `FLOW_HOME` content or environment to the browser except the resolved CLI path and `FLOW_HOME` folder name in error states. (US-8)
- AC-41 Tests of the cockpit shall run without the real Mason CLI, real `FLOW_HOME`, network or real keys: the CLI is replaced by a fake executable or an injected process runner. (US-8)

Machine-readable Mason CLI output (change in flow-engine, additive; owner decision 2026-12-20)
- AC-42 When `status --json` is run, the Mason CLI shall print one JSON object `{ tickets: [{ key, kind, stage, park, openItems, tokens: { input, output, cacheRead, cacheWrite }, costUsd }], skipped: [{ key, reason }] }`, where `costUsd` is the ticket's cost at API prices in USD (a number, 0 when there is no usage), and shall leave the existing text output of `status` unchanged. (US-1)
- AC-43 When `inbox --json` is run, the Mason CLI shall print one JSON object `{ items: [{ id, ticket, kind, title, createdAt }] }` and shall leave the text output of `inbox` unchanged. (US-3)
- AC-44 If a ticket folder cannot be read (old flow, invalid record), then `status --json` shall list it under `skipped` with a short reason (no stack, no secret) and still list every other ticket, with exit code 0. (US-1, US-5)
- AC-45 When the board has skipped folders, the cockpit shall show skipped folders with reason `old-flow` only on the Archive tab, as a collapsed list "N old-flow folders" with each key; every other skipped folder (any other reason) shall be shown on the Active tab as a warning "N skipped" with each key and its reason; all other tickets are still shown. (US-1, US-5) (changed 2026-12-20, owner: 51 old-flow folders hid the board)

External PR review comments as findings (Copilot, Aikido) - owner decision 2026-12-20
Terms: *External finding* = a DevDigest finding made from a GitHub inline review comment written by a configured bot or by a person (source `human`), not by a DevDigest agent. *Source* = its label: `devdigest` (all findings that exist today), `copilot`, `aikido`, `human`, or another label from the setting. *Import* = reading the PR's comments from GitHub and storing them as external findings.
- AC-46 When a repo is polled or synced (`POST /repos/:id/poll`), when the owner opens a PR page, when the owner clicks "Import comments", or when Mason requests it, the studio shall read the PR's inline review comments from GitHub and import the eligible ones (AC-48, AC-55) as external findings of that PR (owner decision 2026-12-20: automatic on poll). (US-9)
- AC-46a (rate limit rule) During a poll the studio shall make at most one list-comments operation per PR (up to 5 pages of 100, the 500-comment limit of AC-49; changed after review 2026-12-20), only for PRs that are open, or closed/merged PRs that were never imported or whose `updated_at` is newer than their last import; it shall import at most 50 PRs per poll (oldest last import first) and leave the rest for the next poll. PR page open, the button and Mason's request always import that one PR (one call). (US-9)
- AC-46b If an import fails for one PR during a poll (GitHub error, rate limit, missing token), then the studio shall log it without secrets, skip that PR, continue with the others, and finish the poll with its normal result; a failed import shall never fail or delay the PR-list sync (the poll result adds counts `comments_imported` and `comments_failed`). The import runs in the background; the poll response returns `comments_import_queued: true` with counts 0; real counts live in `GET /pulls/:id/comments/import-status` (changed after review 2026-12-20, owner rule: poll never waits). (US-9)
- AC-47 The studio shall give every finding a `source` label (default `devdigest` for existing and new agent findings) and shall keep a non-secret setting that maps GitHub logins to source labels, with defaults for Copilot and Aikido. (US-9)
- AC-48 The studio shall import only root comments of a thread (`in_reply_to_id` is null) and shall skip replies. (US-9)
- AC-49 When the studio imports a comment, it shall store: file (`path`), line range (`line`, else `original_line`), a title (first line of the body, at most 120 chars), the full body as rationale (cut at 4,000 chars with a "cut" flag), the GitHub comment id as `external_id`, the comment `html_url`, the author login, the source label, and neutral values for fields an external comment lacks (severity = the lowest level of the existing scale, category `external`, no confidence shown). The studio shall import at most 500 comments per PR per import and report when more exist. (US-9)
- AC-50 The studio shall identify an external finding by PR + source + comment id, so re-importing the same comment updates the stored finding and never creates a second one, also when two imports run at the same time. (US-9)
- AC-51 When an already imported comment's body has changed on GitHub, the next import shall update the stored text, mark the finding `edited`, and keep its accept/dismiss decision. (US-9)
- AC-52 When a later import succeeded in full and an imported comment is no longer on GitHub, the studio shall mark the finding `deleted_on_github`, hide it from the open list and from new eval-case suggestions if it was undecided, and keep it with its decision if it was decided. (US-9)
- AC-53 If the GitHub read fails (offline, no token, API error, rate limit), then the studio shall return an error to the import caller, change nothing, and set no `deleted_on_github` flag; an empty result caused by an error shall never be read as "no comments". (US-9)
- AC-54 When an imported comment is outdated (`is_outdated` true, no anchor in the current diff), the studio shall import it with an `outdated` flag, shall not dismiss it by itself, and shall show it as outdated. (US-9)
- AC-55 When a root comment's author is a person (GitHub user type `User`, not the PR author), the studio shall import it with source `human` and show the author login. When the author is a bot that is not in the source setting (unknown bot), the studio shall not import it and shall report the number skipped per author in the import result. The studio shall read the author type (`User` or `Bot`) from GitHub as an additive field of the comment. (owner decision 2026-12-20) (US-9)
- AC-55a The studio shall skip every comment written by the PR author (compared by login, case-insensitive, with the PR's stored author) and every reply in a thread, so the importer only creates findings from root comments of other authors. (US-9)
- AC-56 The studio shall never write to GitHub during import or any later action on an external finding: no comment, reply, reaction, resolve, review or status. (US-9)
- AC-57 When importing for a repo, the studio shall use the GitHub token chosen by the repo owner (per-owner routing); if a work repo has no `GITHUB_TOKEN_WORK`, then the import shall fail with the configuration error that names `GITHUB_TOKEN_WORK` and shall not try the personal token. (US-9)
- AC-58 The import shall make no LLM call and have no run cost; external findings shall not appear in a DevDigest agent's verdict, score, run history or the Mason gate verdict (AC-32), and shall not change any agent's numbers. (US-9)
- AC-59 When the PR page shows findings, it shall show for an external finding a text badge with its source, the author, a link to the GitHub comment, and the flags `edited`, `outdated`, `deleted_on_github`, `cut`; it shall offer a filter by source; it shall render the body as plain text; and it shall use accept and dismiss like any other finding. All text comes from the message files and is readable by screen readers (not colour only). (US-9)
- AC-60 When the owner or Mason accepts or dismisses an external finding, the studio shall use the same routes `POST /findings/:id/accept|dismiss` and the same rules (AC-31, AC-33) as for agent findings. (US-9, US-6)
- AC-61 When an eval case is made from a decided external finding, the studio shall treat accepted as a real issue and dismissed as noise exactly as for agent findings, and shall record the source on the case. (US-9)
- AC-62 When precision or accept/dismiss counts are shown, the studio shall show them per source and shall not mix external findings into the numbers of a DevDigest agent. (US-9)
- AC-63 When Mason has a verdict for a Copilot, Aikido or human comment, Mason shall find the DevDigest finding by its `source` and `external_id` in the existing PR reviews read, and shall send the verdict through AC-60; if the finding is not there, Mason shall request an import once and look again, and if it is still missing, Mason shall log it and continue. (US-9, US-6)
- AC-64 The DevDigest findings read (`GET /pulls/:id/reviews`) shall return `source`, `external_id`, `html_url`, `author` and the flags of AC-59 as additive fields on each finding, with `source: 'devdigest'` and null for the others on agent findings. (US-9)
- AC-65 When a PR has no comments, or none from a configured source, the import shall succeed with zero counts, create no review record and show the existing empty state. (US-9)
- AC-66 The studio shall render a comment link only when its `html_url` is an `https://github.com/` link, and otherwise show no link. (US-9)

PR overview: findings by source (owner decision 2026-12-20)
Existing building blocks (checked 2026-12-20): accept/dismiss routes (AC-31); eval case from a finding: `GET /findings/:id/eval-draft` returns a draft, then the owner saves it as an eval case of an agent or skill (`POST /agents/:id/eval-cases`, `POST /skills/:id/eval-cases`, then `POST /eval-cases/:id/confirm`), with a client hook in `client/src/lib/hooks/eval.ts`; the PR page already has a findings tab with finding cards. Not existing: any action that turns a finding into a skill update (the skills module has no finding route).
- AC-67 When the owner opens the PR overview page, the studio shall show, next to the DevDigest run results, one group of finding cards per source: each DevDigest agent (as today), `copilot`, `aikido`, `human` and any other configured source, each group with its name and the count of findings (open, accepted, dismissed). (US-10)
- AC-68 The PR overview shall offer a filter by source (all, or one or several sources) and by decision state (open, accepted, dismissed), and the filter shall change the cards and the counts shown in the groups. (US-10)
- AC-69 The studio shall offer the same actions on a finding card of every source: mark relevant (accept), mark not relevant (dismiss), create eval case, add to skill. (US-10)
- AC-70 When the owner chooses "create eval case" on any finding, the studio shall use the existing eval-draft flow (`GET /findings/:id/eval-draft`, owner picks the agent or skill, owner confirms), and shall carry the source into the draft (AC-61). If the draft cannot be built for a finding (for example no file or line), then the studio shall show why and create nothing. (US-10)
- AC-71 When the owner chooses "add to skill" on any finding, the studio shall build a text draft from the finding (title, rationale, file, source; no LLM call) and let the owner pick an existing skill and edit the text; the studio shall change the skill only when the owner saves, through the existing skill update, and shall record the finding id and source in the skill change note. (US-10)
- AC-72 While a source has no findings (no comments, none eligible, or no run yet), the PR overview shall show an empty state for that source with a text that tells which case it is (no run, nothing imported, import failed with a retry action). (US-10)
- AC-73 While an import for the PR runs or has failed, the PR overview shall show its status per source (importing, imported at <time>, failed) and a retry action, and shall keep showing the findings already stored. (US-10)
- AC-74 When the owner accepts, dismisses, creates an eval case or adds to a skill from a card, the studio shall update the card and the group counts at once, and the card shall show that an eval case or skill note exists for it. (US-10)
- AC-75 The PR overview groups, counts, filter, empty states and actions shall use text from the message files, be operable by keyboard and be readable by screen readers (group names as headings, counts as text, state not by colour only). (US-10)
- AC-76 When the owner opens `/mason/epics/<EPIC>`, the cockpit shall make one `board <EPIC> --json` call (shared for 10 s, no `explain`) and show each ticket of the Epic once, in a column named by the engine, with an unknown column shown as an extra column. (US-8)
- AC-77 The Epic page shall write nothing: no approve, reject, stop or drag control, and no write route. Old values shall show the time they were read, and an unknown cost shall read "unknown", never 0. (US-8)
- AC-78 Jira and PR texts on the Epic page shall be plain text. Links go only to `<jiraBase>/browse/<KEY>` over https and to github.com. (US-8)
- AC-79 An engine without `board` shall give 502 `MASON_UNSUPPORTED_SCHEMA` and the text "Update DevDigest or flow-engine"; an unknown Epic or a key that is not an Epic shall give 404. A failed refresh shall keep the old cards with an alert and Retry. (US-8)

## Edge cases
- EC-1 Mason CLI missing or not executable -> AC-11
- EC-2 `FLOW_HOME` missing -> AC-12
- EC-3 `FLOW_HOME` exists but has no tickets -> AC-2
- EC-4 CLI timeout on read -> AC-13; on action -> AC-27
- EC-5 Malformed or oversize JSON, unknown schema -> AC-14, AC-16
- EC-6 Unknown key / bad key shape -> AC-5, AC-15
- EC-7 Ticket locked by a running Mason (`tick`, terminal run) -> AC-15, AC-24
- EC-8 Concurrent approve (two tabs, double click, terminal at the same time) -> AC-25, AC-26
- EC-9 Item closed in the terminal while the UI shows it open -> AC-25
- EC-10 One old-flow or invalid ticket folder (today `status` prints a warning on stderr and skips it; `explain` exits 2 with zod issues) -> AC-44, AC-45: the board lists the other tickets and shows a note "N skipped" with the skipped keys and the reason; AC-14, AC-15 for `explain`.
- EC-11 Dry-run sandbox tickets (`FLOW_HOME/.dry`) -> accepted: no handling (cockpit never passes `--dry-run`)
- EC-12 Mason updated and `explain.v1` gains new fields -> additive fields ignored; a changed schema value -> AC-14
- EC-13 Browser closed while `run` is running -> the process continues; the job keeps its result in memory until read or 1 h; server restart loses the job record but Mason's own state is intact -> AC-24, AC-27
- EC-14 Approve fails, then no `run` must start; two clicks at once on the same ticket start one run at most -> AC-23, AC-24, AC-25
- EC-15 Secrets in CLI stderr or ticket titles -> AC-18
- EC-16 PR files not synced (stale clone, 0 files) -> AC-37
- EC-17 Verdict for a finding that was deleted (review run removed) -> AC-31 (404), Mason logs and continues
- EC-18 `refresh` for a private work repo without `GITHUB_TOKEN_WORK` -> existing config error of per-owner routing; Mason shows it as the gate stop item -> AC-37, AC-39
- EC-19 Copilot / Aikido comments on the PR -> AC-46..AC-66 (imported as external findings)
- EC-20 DevDigest server restarts during a `run` job -> accepted: no handling beyond EC-13
- EC-21 External comment edited on GitHub after import -> AC-51
- EC-22 External comment deleted on GitHub -> AC-52
- EC-23 GitHub offline, no token or API error during import (today `GET /pulls/:id/comments` returns `[]` on error) -> AC-53: never read as "all comments deleted"
- EC-24 Bot comment is outdated (`is_outdated`, no anchor in the current diff) -> AC-54
- EC-25 Comment from an unknown bot -> skipped and counted; from a colleague -> `human` finding -> AC-55
- EC-35 Comment by the PR author, or a reply in a thread -> not imported -> AC-55a
- EC-36 Poll with many PRs, GitHub rate limit hit mid-poll -> AC-46a, AC-46b
- EC-37 Closed or merged PR already imported and not updated since -> no call -> AC-46a
- EC-38 Source group empty while another has cards -> AC-72
- EC-39 "Add to skill" on a finding when no skill exists yet -> AC-71 (owner is told to create a skill first; nothing is created)
- EC-40 Eval draft cannot be built (finding without file or line) -> AC-70
- EC-41 Import running while the owner accepts a card -> AC-50, AC-73 (decision kept)
- EC-26 PR with no comments -> AC-65
- EC-27 Bot reply inside a thread -> AC-48
- EC-28 Two imports at the same time (UI open plus Mason gate) -> AC-50
- EC-29 Work repo without `GITHUB_TOKEN_WORK` -> AC-57
- EC-30 More than 500 comments on one PR, or a body over 4,000 chars -> AC-49 (cut, flagged)
- EC-31 Comment `html_url` that is not an https github.com link -> AC-66
- EC-32 Mason sends a verdict for a comment DevDigest has not imported yet -> AC-63
- EC-33 `status --json` is not supported by an older Mason -> AC-14 (`MASON_BAD_OUTPUT`, message says to update flow-engine)
- EC-34 Cost USD missing for a ticket with no usage -> AC-42 (`costUsd: 0`, never null when usage exists)

## Inputs & provenance
| Input | Source | When missing |
|---|---|---|
| Ticket list (key, kind, stage, park, open count, tokens, cost USD, skipped) | Mason CLI `status --json` (new, additive, AC-42, AC-44) | CLI missing -> AC-11; home missing -> AC-12; old CLI -> EC-33 |
| Ticket detail | Mason CLI `explain <KEY> --json` (`explain.v1`) | unknown key -> AC-15; bad JSON -> AC-14 |
| Open items of all tickets | Mason CLI `inbox --json` (new, additive, AC-43), plus `explain` per ticket for files and choices | as above |
| Cost USD per ticket | `status --json` `costUsd` (the "at API prices" figure, notional on a subscription); `explain.tokens` has tokens only | AC-42 |
| Epic board (cards, columns, PR and CI, cost, stored Jira comments with the time they were read) | Mason CLI `board <EPIC> --json` (`epic-board.v1`), read from Mason files only, one call per Epic | old CLI -> `MASON_UNSUPPORTED_SCHEMA`; unknown Epic or not an Epic -> 404 (AC-79) |
| Approve / reject / run result | Mason CLI exit code and output | AC-15, AC-27 |
| CLI path | env `FLOW_ENGINE` only (AC-9), default `$HOME/flow-engine/bin/flow-engine` | AC-11 |
| `FLOW_HOME` | env `FLOW_HOME`, default `~/flow` (same rule as Mason) | AC-12 |
| Phase 2 switch | non-secret setting, default off | AC-29 |
| Finding id | DevDigest review DB; sent by Mason as path param | 404 (AC-31) |
| Repo id, PR id for the gate | DevDigest repos / pulls routes | AC-38 |
| Copilot / Aikido PR comments | GitHub inline review comments of the PR, read through the existing GitHub port (`listReviewComments`, same data as `GET /pulls/:id/comments`), with the token chosen by repo owner | fetch error -> AC-53; no comments -> AC-65 |
| Bot login -> source label map | non-secret workspace setting; defaults (checked 2026-12-20 on SkillsTown PR review comments): `Copilot` (type Bot) -> `copilot`, `aikido-pr-checks[bot]` -> `aikido` | unknown bot -> skipped (AC-55); a person -> `human` (AC-55) |
| PR author login | `pull_requests.author` (existing, set by poll and sync) | missing -> no PR-author skip, replies still skipped |
| Comment author type (`User` / `Bot`) | GitHub comment `user.type` (new additive field on the comment contract) | missing -> treat as unknown bot (skipped, safe side) |

## Cross-module interactions
```mermaid
sequenceDiagram
  participant UI as DevDigest client (Mason pages)
  participant API as DevDigest server (mason module)
  participant CLI as flow-engine CLI (subprocess)
  participant Home as FLOW_HOME (~/flow)
  participant Mason as Mason (gate stage)
  participant DD as DevDigest API (repos, pulls, findings)
  participant GH as GitHub (read only)
  UI->>API: GET board / ticket / inbox / epics
  API->>CLI: status | inbox | explain KEY | board EPIC --json
  CLI->>Home: read (no lock, no model, no network)
  CLI-->>API: output
  API-->>UI: validated DTO or error code
  UI->>API: POST approve (item, reject?)
  API->>CLI: approve ID [--reject]
  CLI->>Home: updateState (only writer)
  UI->>API: POST run KEY (confirmed)
  API->>CLI: run KEY (job)
  Mason->>DD: POST /repos/:id/refresh
  Mason->>DD: GET /pulls/:id (files synced, >0)
  Mason->>DD: gate review (get_findings / run_agent_on_pr)
  Mason->>DD: POST /findings/:id/accept or dismiss
  Mason->>DD: POST /pulls/:id/comments/import (Copilot, Aikido)
  DD->>GH: read inline review comments only (token by repo owner)
  Mason->>DD: GET /pulls/:id/reviews (find finding by source + external_id)
  Mason->>DD: POST /findings/:id/accept or dismiss (external finding)
```
(`GH` = GitHub API. Participant: `participant GH as GitHub (read only)`.)

Contract shapes (new shared contract, additive; both `vendor/shared` copies identical, in `server/` and `client/`):
- `MasonBoardItem { key: string; kind: string; stage: string; park: string | null; openItems: number; tokens: { input: number; output: number; cacheRead: number; cacheWrite: number } | null; costUsd: number | null }`
- `MasonBoard { tickets: MasonBoardItem[]; skipped: { key: string; reason: string }[] }`
- `MasonTicket`: the `explain.v1` object as is (`schema, key, kind, route?, stage, stages[], park, children[], open[], decidedNotHandled[], tokens, traps[], next`), validated with the same field rules (strict on known fields, unknown fields ignored).
- `MasonInboxItem { id: string; ticket: string; kind: string; title: string; files: string[]; choices: string[]; depth: 'deep' | 'short'; createdAt: string }`
- `MasonActionRequest { itemId: string; reject?: boolean }`; `MasonActionResult { ok: boolean; exitCode: number; output: string }` (output redacted, capped)
- `MasonRunJob { jobId: string; key: string; state: 'running' | 'finished' | 'failed' | 'cancelled'; exitCode: number | null; tail: string }`
- `MasonError { code: 'MASON_NOT_INSTALLED' | 'MASON_HOME_MISSING' | 'MASON_TIMEOUT' | 'MASON_BAD_OUTPUT' | 'MASON_UNSUPPORTED_SCHEMA' | 'MASON_BUSY' | 'MASON_ITEM_CLOSED' | 'MASON_CLI_ERROR' | 'MASON_WRITES_DISABLED'; message: string }`
- Settings (non-secret): `mason_writes_enabled: boolean` (default false). The CLI path is env `FLOW_ENGINE` only (AC-9), not a setting.
- DevDigest compact verdict (MCP, additive): each finding gets `id: string`.
- Flow-engine side (a dependency outside DevDigest, decided 2026-12-20): `status --json` and `inbox --json` as in AC-42..AC-44 (additive; text output unchanged). `MasonBoard` is `{ tickets: MasonBoardItem[]; skipped: { key: string; reason: string }[] }` (replaces the earlier `skipped: number`); `costUsd` is a number.
- Finding (additive, both copies; `GET /pulls/:id/reviews` and the finding DTO): `source: string` (default `'devdigest'`), `external_id: number | null` (GitHub comment id), `html_url: string | null`, `author: string | null`, `flags: { edited: boolean; outdated: boolean; deleted_on_github: boolean; cut: boolean }` (all false on agent findings).
- Import: `POST /pulls/:id/comments/import` (no body) -> `{ imported: number; updated: number; unchanged: number; flagged_deleted: number; skipped_by_author: { author: string; count: number }[]; truncated: boolean }`; error codes `EXTERNAL_IMPORT_UNAVAILABLE` (GitHub read failed, AC-53) and the existing configuration error for a missing token (AC-57). It issues only GitHub reads.
- Setting (non-secret): `external_review_sources: { login: string; source: string }[]` (max 20 entries; source 1-30 chars `[a-z0-9_-]`; defaults per AC-47).
- Where external findings live: attached to the PR through one review record per PR and source (no agent, no run, no score), so existing accept/dismiss, delete and eval-case code keeps working; any screen that assumes an agent name shows the source instead.
- Caching: board/ticket reads may be cached in memory <= 10 s; a write command drops the cache of that ticket; nothing is persisted.

## Non-functional
- NF-1 Board load (<= 50 tickets) <= 3 s p95 on the owner's machine; one ticket page <= 1 s p95 (an `explain` call reads files only).
- NF-2 Read command timeout 15 s; `approve` timeout 60 s; output cap 4 MiB; excerpts in errors <= 300 chars; run tail <= 2 KB.
- NF-3 At most 1 write or `run` command per ticket key at a time; at most 2 read subprocesses at once in the server.
- NF-4 0 secrets in logs, responses, errors and test output (a fake token string placed in CLI stderr is searched in all captured output).
- NF-5 The subprocess gets 0 secrets (test: with `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `DATABASE_URL` and `FLOW_DRY_RUN` in the base env, none of them reaches a fake CLI; only the AC-6 allowlist plus `FLOW_HOME` does).
- NF-6 a11y: board, ticket page and inbox meet WCAG 2.1 AA (contrast >= 4.5:1, state not by colour only, buttons have text labels, errors announced to screen readers).
- NF-7 UI strings come from the message files (English only).
- NF-8 Back-compat: existing server and client suites pass unchanged; changes to shared contracts are additive and identical in both copies (sync test green).
- NF-9 Auto-sync wait is bounded: at most 3 retries x 5 s (15 s) before the gate stops (AC-37).
- NF-10 Import of one PR with up to 500 comments finishes in <= 10 s p95 and makes the same number of GitHub read calls as `GET /pulls/:id/comments` (no extra calls per comment); 0 GitHub write calls and 0 LLM calls (counted with mocks).
- NF-11 Import is idempotent: running it twice on unchanged comments gives `imported: 0, updated: 0` the second time and the same finding ids.
- NF-12 Body cut at 4,000 chars, title at 120 chars, source label 1-30 chars, at most 20 login mappings.

## Untrusted inputs
- Ticket titles, child titles, item titles, file names, park reasons and trap text come from Jira and the model through the CLI. They are data: rendered as plain text (AC-17), never executed, never put in a shell string, never sent to a model by the cockpit.
- Key and item id from the browser are validated by strict patterns before use (AC-5); the CLI is started without a shell (AC-4).
- CLI stdout/stderr is parsed with a strict schema and capped (AC-14, AC-16); errors are redacted (AC-18).
- Findings' text that Mason reads from DevDigest is already treated as untrusted by Mason (fenced); the cockpit adds no new model input.
- Finding ids Mason sends are path params validated by the existing route schema.
- External comment bodies, titles, author logins and links come from GitHub and any bot or person can influence them. They are stored as data, rendered as plain text (AC-59), links only for https github.com (AC-66), cut by length (AC-49), and are never sent to a model by this feature (AC-58). Any later use of them in a prompt (for example Mason's own triage) keeps Mason's existing fencing; DevDigest agents do not read external findings.

## Future (not part of this spec)
- DevDigest as the single registry of skills for Mason roles: Mason reads role skills from DevDigest instead of its own `skills/` folder.
- Shared eval cases: DevDigest keeps eval cases (incl. those made from Mason verdicts); Mason runs them with its own `eval` runner and reports precision back.
- Cockpit actions beyond approve / reject / run (replan, abandon, unblock...), `reject --note`, and a Mason-driven ticket start.

## Open questions
1. Resolved 2026-12-20 (owner decision): AC-23 one button, approve then `run`, no paid-step confirmation.
2. Resolved: AC-33 latest wins, the other flag is cleared (checked in code).
3. Resolved: AC-38 via `GET /repos` + `GET /repos/:id/pulls` (checked live).
4. Resolved 2026-12-20: EC-10 shows "N skipped" with keys and reasons (AC-44, AC-45).
5. Resolved 2026-12-20: `--json` for `status` and `inbox` with USD cost (AC-42, AC-43).
6. Resolved 2026-12-20: Copilot and Aikido comments are imported as findings with a source label (AC-46..AC-66).
7. Resolved 2026-12-20: AC-46 import is automatic on poll (rate rule AC-46a, failure isolated AC-46b).
8. Resolved: bot logins checked on SkillsTown PRs: `Copilot` and `aikido-pr-checks[bot]`.
9. Resolved 2026-12-20: AC-55 people are imported as `human` (PR author and replies skipped, AC-55a).
11. Resolved: AC-71 draft text plus the existing skill editor (owner 2026-12-20).
10. Noted: today `GET /pulls/:id/comments` is a live proxy with no storage and returns `[]` on any error, and the comment contract has no bot flag and no edit time. The import therefore needs its own error path (AC-53), a login list (AC-47) and body comparison for edits (AC-51). Findings today need severity, category and confidence; AC-49 fixes neutral values (the exact "lowest" severity value is for the planner).

## Traceability
| User story | Acceptance criteria |
|---|---|
| US-1 | AC-1, AC-2, AC-8, AC-10, AC-42, AC-44, AC-45 |
| US-2 | AC-3, AC-8 |
| US-3 | AC-19, AC-43 |
| US-4 | AC-20, AC-21, AC-22, AC-23, AC-24, AC-25, AC-26 |
| US-5 | AC-9, AC-11, AC-12, AC-13, AC-14, AC-15, AC-27, AC-44, AC-45 |
| US-6 | AC-30, AC-31, AC-32, AC-33, AC-60, AC-63 |
| US-7 | AC-35, AC-36, AC-37, AC-38, AC-39 |
| US-8 | AC-4, AC-5, AC-6, AC-17, AC-18, AC-22, AC-23, AC-28, AC-29, AC-40, AC-41 |
| US-9 | AC-46, AC-46a, AC-46b, AC-47..AC-66 (incl. AC-55a) |
| US-10 | AC-67..AC-75 |

| Goal | Acceptance criteria |
|---|---|
| G1 | AC-1, AC-2, AC-3, AC-8, AC-10, AC-42..AC-45 |
| G2 | AC-19..AC-29 |
| G3 | AC-4, AC-6, AC-7 |
| G4 | AC-30..AC-34 |
| G5 | AC-35..AC-39 |
| G6 | AC-11..AC-18, AC-24, AC-25, AC-27 |
| G7 | AC-46..AC-75 |

## Verification hints
- AC-1..AC-3, AC-8: service tests with a fake CLI returning canned `status` / `explain` JSON; route test that no write route exists in phase 1; UI test renders board and ticket.
- AC-4, AC-5, AC-6, NF-5: unit test of the runner - args array, no shell, bad key rejected, env is the AC-6 allowlist plus `FLOW_HOME`, no keys or tokens.
- AC-7: no new DB table or migration; grep of the module for DB imports.
- AC-9..AC-16: fake CLI variants (missing, exit 2, exit 3, sleep > limit, garbage JSON, wrong `schema`, 5 MiB output); assert error codes and that the process group is killed.
- AC-17, AC-18, NF-4: render a title with `<img onerror>` and a fake token in stderr; assert plain text and absence in captured output.
- AC-19..AC-24: inbox route test with two tickets; approve and reject call the fake CLI with the right args; one Approve click calls `approve` then `run` (in that order, fake CLI log); a failing `approve` -> no `run` call; `RUN_CLOSES_TICKET` needs a second confirmation.
- AC-25: two parallel approve requests to a fake CLI -> exactly one invocation reaches it, the other gets 409.
- AC-27: fake CLI that hangs on `approve`; timeout, then re-read.
- AC-29: `mason_writes_enabled=false` -> 403 on write routes.
- AC-30..AC-34: route tests for accept/dismiss (existing) incl. 404; MCP verdict test shows finding `id`; opposite-decision test.
- AC-35..AC-39: flow-engine side tests with a fake DevDigest HTTP: refresh then pull with 0 files three times -> gate stops with an item; files > 0 -> gate proceeds. Live check: the stale-clone case (0 files before the first `GET /pulls/:id`) now gives the real file count.
- AC-42..AC-45: flow-engine tests for `status --json` / `inbox --json` (text output byte-identical, one broken ticket in `skipped`, others listed, exit 0); cockpit board test with a skipped ticket.
- AC-46..AC-50, NF-11: service tests with a mock GitHub returning Copilot, Aikido, human and reply comments; import twice, then in parallel; assert one finding per comment id, same ids, counts, skipped authors.
- AC-46a, AC-46b, AC-55, AC-55a: poll test with 3 PRs (one open, one closed and unchanged, one failing) -> GitHub mock sees 2 list calls, poll result still returns, `comments_failed: 1`; a person's root comment becomes `human`, PR-author comment, reply and unknown bot are skipped and counted.
- AC-67..AC-75: client tests render groups per source with counts, filter, empty states; accept/dismiss on a Copilot card calls the existing routes; "create eval case" uses the eval-draft route; "add to skill" opens the skill editor with a draft and saves nothing until the owner saves.
- AC-51, AC-52, AC-54: change a body, remove a comment (full fetch), mark one outdated; assert flags and that decisions are kept.
- AC-53: mock GitHub that throws or returns an error -> `EXTERNAL_IMPORT_UNAVAILABLE`, DB unchanged, no deleted flags.
- AC-56, AC-58, NF-10: mock GitHub records 0 write calls; mock LLM 0 calls; agent verdict and score of the PR unchanged.
- AC-57: mock secrets with only `GITHUB_TOKEN` for a work repo -> error naming `GITHUB_TOKEN_WORK`.
- AC-59, AC-66: client test renders source badge, flags, filter, plain-text body (`<img onerror>` stays text), no link for a non-github `html_url`.
- AC-60..AC-62: accept/dismiss route test on an external finding; eval case from it carries the source; per-source counts.
- AC-63, AC-64: reviews read shows `source` and `external_id`; flow-engine test with a fake DevDigest where the finding appears only after one import call.
- NF-8: `server/test/vendor-shared-sync.test.ts` stays green after adding the new contract file in both copies.
- NF-6: client a11y test (roles, labels, text states).
