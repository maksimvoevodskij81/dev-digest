# `@devdigest/web` — the studio (Next.js 15)

The DevDigest UI: import repos, browse pull requests, run and read AI reviews,
and author agents. App Router + React Server/Client components, data via
**TanStack Query** hooks over the Fastify API. (This is the starter surface;
later milestones add the Skills, Memory, Eval, Blast/Brief, multi-agent, CI, and
dashboard screens.)

- **Stack:** Next.js 15 (App Router), React 19, TanStack Query, `next-intl`
  (messages in `messages/<locale>/*.json`), `recharts`, `mermaid`,
  `react-markdown`. UI primitives are vendored under `src/vendor/ui`
  (`@devdigest/ui`) and shared Zod contracts under `src/vendor/shared`
  (`@devdigest/shared`).
- **API base:** `NEXT_PUBLIC_API_BASE` (default `http://localhost:3001`), used by
  `src/lib/api.ts`. Every data hook lives in `src/lib/hooks/*`.
- **Run:** `pnpm dev` (`:3000`). **Test:** `pnpm test` (vitest + jsdom, fetch
  mocked — no API needed). **Typecheck:** `pnpm typecheck`.

## UI route map

Routes (`src/app/**/page.tsx`) and the API surface each leans on (via
`src/lib/hooks/*` → `src/lib/api.ts`):

```mermaid
flowchart TD
  ROOT["/"] -->|"useRepos → GET /repos"| PULLS["/repos/:repoId/pulls<br/>PR list"]
  ONB["/onboarding<br/>add repo"] -->|"POST /repos"| API[("Fastify API")]
  PULLS --> PR["/pulls/:number<br/>review detail<br/>(overview · diff · findings)"]

  AGENTS["/agents"] --> AGENT["/agents/:id<br/>editor (config)"]
  SETTINGS["/settings/:section<br/>API keys · models"]
  MASON["/mason<br/>board"] --> MTICKET["/mason/tickets/[key]<br/>ticket"]
  MASON --> MINBOX["/mason/inbox<br/>inbox"]
  MASON --> MEPIC["/mason/epics/[key]<br/>Epic board (read only)"]

  PULLS -->|"GET /repos/:id/pulls · /repos/:id/index-state"| API
  PR -->|"GET /pulls/:id · /reviews · /pulls/:id/comments<br/>POST /pulls/:id/review · /findings/:id/(accept|dismiss)"| API
  AGENTS -->|"/agents · /agents/:id"| API
  SETTINGS -->|"/settings · /providers"| API
  MASON -->|"GET /mason/board · /mason/tickets/:key/peek"| API
  MTICKET -->|"GET /mason/tickets/:key"| API
  MEPIC -->|"GET /mason/epics/:key"| API
  MINBOX -->|"GET /mason/inbox · /mason/runs<br/>POST /mason/tickets/:key/(decide|pr-decision|action|test|cancel)"| API
```

Mason pages (`/mason`, `/mason/tickets/[key]`, `/mason/epics/[key]`, `/mason/inbox`) show Mason's state. Approve and Reject, and Merge, Finish and Recheck for a green PR, and Add ticket (for an archived ticket: Restore and continue, or Start over), Archive, Restore and Start over appear
after you turn them on with the switch on the inbox page; every click except Archive, Restore and Recheck also runs the ticket. The last four need an engine whose `status --json` has `closed`. The pages need the server to find a
flow-engine CLI with `status --json` / `inbox --json` (the Epic board also needs `board KEY --json`; an older engine gives the text "Update DevDigest or flow-engine"); `FLOW_ENGINE` is read when the server starts (restart after
a change). The CLI gets an allowlisted env only (no keys or tokens). The same switch turns on **Test** on a ticket page, for a task whose `explain` has `test`: Mason sends requests to the test environment, and the ticket does not run.

Cross-cutting chrome lives in `src/components/app-shell` (nav, breadcrumbs,
`g`-then-key shortcuts). Pages are thin; feature logic sits in colocated
`_components/<Name>/` folders, each with its own `*.test.tsx`.

## Testing

Component/interaction tests (`*.test.tsx`) run under vitest + jsdom with `fetch`
mocked, so they need neither the API nor a browser. The real browser journeys
(client + API + seeded DB) are covered by the deterministic agent-browser suite
in [`../e2e`](../e2e/README.md) and the `e2e-web.yml` workflow. See
[`../TESTING.md`](../TESTING.md).
