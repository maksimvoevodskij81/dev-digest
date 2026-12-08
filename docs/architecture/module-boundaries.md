# Module boundaries (server)

Invariants every server change must keep. Reviewers: cite this file when a change breaks a rule.

## MB-1: routes do not touch the database
Route files `server/src/modules/<module>/routes.ts` must not import from `server/src/db/`
(no `db/schema`, no Drizzle tables, no `container.db` queries). A route parses the request,
calls one service method and returns the result. Data access lives in the module's
`repository.ts`, called from `service.ts`.

Known legacy exceptions, to be moved later: `polling`, `pulls`, `settings`, `workspace`.
Any NEW direct database access in a route file - including in these modules - is a violation.

## MB-2: services do not import Fastify
`service.ts` files must not import `fastify` types or touch `req` / `reply`.

## MB-3: adapters only through the container
Modules never `new` an adapter (GitHub, LLM, git); they get it from the DI container.
