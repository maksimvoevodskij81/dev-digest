---
name: workflow-retro
description: Retrospective of a finished multi-agent workflow (an SDD run, /run-plan, a subagent pipeline) - tokens, cache reads/writes, tool calls, duration, run order and parallelism per agent, including nested subagents, plus concrete improvements. Run manually only, after the workflow, with /workflow-retro [deep] [since <time>].
disable-model-invocation: true
argument-hint: "[deep] [since <ISO time>]"
---

# workflow-retro

Goal: the next run of the pipeline is cheaper and smoother than this one. Manual only, never
automatic.

## Data
- **Default (in context):** use what this session already knows - which agents ran, in which
  order, their reports, retries, fixes after review, and the usage numbers the harness reported.
- **`deep`:** also read the transcripts from disk; the parent's usage summary can miss nested
  subagents, the files do not:
  `node .claude/skills/workflow-retro/scripts/collect.mjs [--session <id>] [--since <ISO time>]`
  It prints one row per subagent run (agent, model, task, turns, output tokens, cache read, cache
  write, tool calls by name, duration) and the max parallelism. Use `--since` to cut to one run.
  Read-only; never open other projects' transcripts.

## Analyse
For each agent and for the run as a whole, answer with numbers from the data:
1. **Cost drivers** - which agent/task used the most cache read + output, and why (many Bash
   calls, re-reading the same files, big preloaded skills, a long plan file read by everyone).
2. **Duplicated context** - the same file or doc read by several agents (candidate: put it in the
   plan, or preload it once).
3. **Order and parallelism** - did independent tasks really run in parallel? Where did the chain
   wait on one slow task?
4. **Friction** - retries, blocked hooks, fixes after architecture review, failed checks, things
   an agent could not do (and why), questions it had to guess.
5. **What went well** - steps that were cheap and right first time.

## Output
1. **In chat:** a short table (the collector table, trimmed) + 3-7 concrete actions, each with the
   file it changes and the expected effect, for example:
   - "planner: read files with Read instead of 78 Bash calls -> fewer turns (`.claude/agents/implementation-planner.md`)"
   - "move architecture-reviewer to sonnet" / "lower concurrency to 2" / "split T5: UI + tests".
2. **Ledger:** append one line to `docs/retros/ledger.md` (create the file with a header if missing):
   `| YYYY-MM-DD | <workflow/feature> | <agents runs> | <max parallel> | <output tokens> | <cache read> | <wall time> | <top action> |`
   The ledger shows the trend between runs; never rewrite old lines.
3. Module-specific lessons go to that package's `INSIGHTS.md` through `/engineering-insights`, not here.

## Rules
- Propose, do not apply: changes to agents or skills are made only after the user agrees.
- No secrets or prompt contents in the ledger, only numbers and short labels.
