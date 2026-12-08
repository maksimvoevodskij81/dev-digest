# devdigest-mcp

A thin local MCP server that lets Claude Code (or any MCP client) use DevDigest from the terminal.
It talks to the running DevDigest API over HTTP and has no business logic of its own.

```
Claude Code ──stdio──▶ devdigest-mcp ──HTTP──▶ DevDigest API (:3001) ──▶ Postgres, LLM, GitHub
```

## Run

1. Start DevDigest: `cd server && pnpm dev`.
2. Install once: `cd mcp-server && pnpm install`.
3. Claude Code picks the server up from `.mcp.json` in the repo root (approve it once, check with `/mcp`).

Separate start / checks:

| Command | What it does |
|---|---|
| `pnpm start` | Run the server on stdio |
| `pnpm call` | List tools with descriptions and `readOnlyHint` |
| `pnpm call get_findings '{"repo":"owner/name","pr_number":3}'` | Call one tool, same as Claude Code |
| `pnpm inspect` | Open MCP Inspector |

Env: `DEVDIGEST_API_URL` (default `http://localhost:3001`), `MCP_TOOL_TIMEOUT` (ms one call may block, default 150000).

## Tools

| Tool | Read-only | Calls | Why it exists |
|---|---|---|---|
| `list_agents` | yes | `GET /agents`, `GET /agents/skill-counts` | Only DevDigest knows its reviewer config |
| `run_agent_on_pr` | no (starts an LLM run) | `POST /pulls/:id/review`, polls `GET /pulls/:id/runs`, then `GET /pulls/:id/reviews` | The API is fire-and-forget; the tool waits for the verdict |
| `get_findings` | yes | `GET /pulls/:id/reviews` | Stored verdict, newest review per agent, or one `run_id` |
| `get_conventions` | yes | `GET /repos/:id/conventions` | Repo rules from the L02 Conventions Extractor |
| `get_blast_radius` | yes | `GET /pulls/:id/blast` | Changed symbols, callers (`file:line`), endpoints and crons; no LLM; `degraded` + `next` when the index is incomplete |

Repos and PRs are given the way a person says them (`"owner/name"`, `pr_number: 3`); the server maps them to
internal ids with `GET /repos` and `GET /repos/:id/pulls`. `list_prs` / `list_repos` are not tools on purpose:
`gh` and the GitHub MCP already do that.

## Design rules

- Description says **when** to call the tool; that is what Tool Search matches on.
- Answers are compact JSON: findings sorted CRITICAL first, long text clipped, dismissed findings dropped.
- Errors name the next step: the valid repos / PR numbers / agent names, or "start the API".
- Raw API error bodies are never forwarded (they can contain SQL).

## Expected flow

> "Review PR #3 in dev-digest with Security Reviewer and tell me if there are critical findings."

`list_agents` → `run_agent_on_pr` → (`get_findings` if the run is still going after the timeout).
