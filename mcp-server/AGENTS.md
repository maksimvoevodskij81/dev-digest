# mcp-server (devdigest-mcp)

Local MCP server (stdio) over the DevDigest Fastify API. Claude Code starts it from `.mcp.json`.

## Commands (run in mcp-server/)
- pnpm start - run the server (stdio; normally Claude Code does this)
- pnpm call - list tools; pnpm call <tool> '<json>' - call one tool like Claude Code does
- pnpm inspect - MCP Inspector in the browser
- pnpm typecheck, pnpm test

## Rules
- No business logic here. A tool = one or a few calls to existing API routes. If a tool needs
  new data, add a route in server/ first.
- stdout is the protocol channel. Log only with console.error.
- Every tool: short "when to call" description, described args, compact answer, an error that
  names the next step (valid values or what to start), readOnlyHint: true when it only reads.
- Never forward raw API error bodies: they can contain SQL or stack details (see src/api.ts).
- The DevDigest API must be running (cd server && pnpm dev).

## Read when
- Adding or changing a tool -> README.md
- Before any change here -> INSIGHTS.md
