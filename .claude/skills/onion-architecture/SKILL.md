---
name: onion-architecture
description: "Onion (ports & adapters) architecture for DevDigest server modules (Fastify 5 + Drizzle + DI Container). Use BEFORE adding or changing anything under server/src/modules, server/src/adapters or server/src/platform — new route, service, repository, external integration — and when reviewing server diffs for layer violations. Enforces: routes → service → repository/ports, dependencies point inward, adapters only at the edge via the Container. Does NOT repeat Fastify or Drizzle API details — see fastify-best-practices and drizzle-orm-patterns."
version: 1.0.0
---

# Onion architecture — DevDigest server

Layering rules only. Fastify API details → `fastify-best-practices`;
Drizzle query/schema details → `drizzle-orm-patterns`. Sources: [README.md](README.md).

## The layers (inside → out)

| Ring | What | Where in DevDigest |
|---|---|---|
| 1. Domain | Types, Zod contracts, pure business rules | `src/vendor/shared/contracts/*`, `modules/<x>/helpers.ts`, `modules/<x>/constants.ts` |
| 2. Ports | Interfaces for the outside world | `GitHubClient`, `GitClient`, `LLMProvider`, `SecretsProvider`, `CodeIndex`, `Embedder`, `AuthProvider` in `@devdigest/shared` |
| 3. Application | Use cases / orchestration | `modules/<x>/service.ts` |
| 4. Infrastructure | DB access + port implementations + wiring | `modules/<x>/repository.ts` (Drizzle), `src/adapters/*`, `src/platform/container.ts` |
| 5. Delivery | HTTP transport | `modules/<x>/routes.ts` (one Fastify plugin per feature) |

## The dependency rule
**Source imports point inward only.** A ring may import rings closer to the centre, never farther out.
- `helpers.ts` / contracts: no Fastify, no Drizzle, no `Container`, no I/O.
- `service.ts`: no `FastifyRequest`/`reply`, no HTTP status codes. Talks to the DB only via its
  repository and to the outside only via ports obtained from the `Container`.
- `repository.ts`: no business decisions (validation, permissions, defaults beyond column defaults).
- `routes.ts`: no `container.db`, no `container.github()/git/llm()/secrets`, no business logic.
- `modules/*` never imports from `src/adapters/*` — only from the `Container` (ports).

## What each file may do

**routes.ts** (delivery)
- Declare Zod schemas (from `@devdigest/shared` or local `z.object` for params).
- `const { workspaceId, userId } = await getContext(app.container, req)`.
- Call exactly one service method; map "not found" to `throw new NotFoundError(...)`.
- Nothing else. If you write `if`s about the domain here — move them to the service.

**service.ts** (application)
- `constructor(private container: Container)`; build its repository from `container.db`
  (`this.repo = new XRepository(container.db)`) or use a container getter (`container.agentsRepo`).
- Orchestrate: repository calls, port calls (`await this.container.github()`), mapping via helpers.
- Own transactions: when one use case writes several tables, open `db.transaction(async (tx) => …)`
  in the service and pass `tx` to repository methods.
- Throw domain errors from `src/platform/errors.ts` (`NotFoundError`, `ValidationError`,
  `ExternalServiceError`, `ConfigError`) — never raw HTTP errors.

**repository.ts** (infrastructure)
- `constructor(private db: Db)`; Drizzle queries over `db/schema` tables; always scope by `workspaceId`.
- Return rows (`db/rows.ts` types); mapping row → DTO lives in `helpers.ts` (`toXDto`).

**adapters/<name>/** (infrastructure)
- Implement a port interface; the only place that imports an SDK (octokit, simple-git, openai…).
- Registered in `platform/container.ts`; a mock for tests in `src/adapters/mocks.ts`.

## Recipe — new feature module `<x>`
1. Contract: NEW file `src/vendor/shared/contracts/<x>.ts` (+ identical copy in `client/`). Never edit existing contract files.
2. Schema: check `src/db/schema/` first — the table may already exist. New column → `pnpm db:generate` → `pnpm db:migrate`; never edit existing migrations.
3. `repository.ts` → `helpers.ts` (row→DTO, pure rules) → `service.ts` → `routes.ts`.
4. Register the plugin in `src/modules/index.ts` (static import + entry); add a container getter if other modules need the repository.
5. Tests: pure helpers + service with `ContainerOverrides`/mocks in `*.test.ts`; anything hitting Postgres in `*.it.test.ts`.

## Recipe — new external integration
1. Port: interface in a NEW shared contract file.
2. Adapter: `src/adapters/<name>/<impl>.ts` implementing it.
3. Wire: lazy getter/factory in `Container` (+ `ContainerOverrides` field).
4. Mock: class in `src/adapters/mocks.ts`. Services and tests depend on the interface only.

## Good / bad

Good — `modules/agents` (thin route → service → repository):
```ts
// routes.ts
app.get('/agents/:id', { schema: { params: IdParams } }, async (req) => {
  const { workspaceId } = await getContext(app.container, req);
  const agent = await service.get(workspaceId, req.params.id);
  if (!agent) throw new NotFoundError('Agent not found');
  return agent;
});
// service.ts
async get(workspaceId: string, id: string) {
  const row = await this.repo.getById(workspaceId, id);
  return row ? toAgentDto(row) : undefined;
}
```

Bad (illustrative, the pattern found in `modules/pulls/routes.ts`) — data access and adapter calls inside the route:
```ts
// routes.ts  ✗ query in the delivery layer, no service, no repository
app.get('/repos/:id/pulls', async (req) => {
  const [repo] = await container.db.select().from(t.repos).where(eq(t.repos.id, req.params.id));
  const gh = await container.github();          // ✗ adapter called from a route
  return gh.listPulls(repo.owner, repo.name);    // ✗ orchestration in a route
});
```
Fix: move the query to `PullsRepository`, the GitHub call + orchestration to `PullsService`,
and leave the route with `getContext` + one service call.

## Review checklist (for pr-self-review)
CRITICAL
- [ ] `container.db`, `container.github()/git/llm()/secrets` used in a `routes.ts`.
- [ ] `modules/*` imports from `src/adapters/*`.
- [ ] Existing file in `vendor/shared/` or `db/migrations/` edited.
- [ ] Service imports Fastify types or returns HTTP status codes.

WARNING
- [ ] Business rule (permissions, validation, defaults) in a repository.
- [ ] Repository query not scoped by `workspaceId`.
- [ ] New service/helper without a test; DB test not named `*.it.test.ts`.
- [ ] New adapter without a mock in `adapters/mocks.ts`.
- [ ] Module not registered in `modules/index.ts`.

Known legacy violations (do not copy, fix only when touching that code):
`modules/pulls/routes.ts`, `modules/settings/routes.ts` (test-connection), `modules/polling/routes.ts`,
`modules/workspace/routes.ts` use `container.db`/adapters directly in routes.
