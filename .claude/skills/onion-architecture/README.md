# onion-architecture — sources

Skill version: 1.0.0 (2026-12-01). Scope: layering of `server/` (Fastify 5 + Drizzle + DI Container).
Deliberately excludes Fastify API details (`fastify-best-practices`) and Drizzle query/schema details
(`drizzle-orm-patterns`) to avoid duplication.

## Onion / Clean / Hexagonal — the idea
- Jeffrey Palermo, The Onion Architecture, part 1 (2008) — https://jeffreypalermo.com/2008/07/the-onion-architecture-part-1/
- Jeffrey Palermo, The Onion Architecture, part 3 (2008) — https://jeffreypalermo.com/2008/08/the-onion-architecture-part-3/
- Robert C. Martin, The Clean Architecture (dependency rule) — https://www.8thlight.com/uncle-bob/2011/11/22/Clean-Architecture.html
- Mark Seemann, Layers, Onions, Ports, Adapters: it's all the same — https://blog.ploeh.dk/2013/12/03/layers-onions-ports-adapters-its-all-the-same/
- NDepend, Onion Architecture layers explained — https://blog.ndepend.com/onion-architecture-layers/

## Applied to our tools
- Fastify Plugins Guide (encapsulation, one plugin per feature) — https://fastify.dev/docs/v5.7.x/Guides/Plugins-Guide/
- mcollina/fastify-best-practices, plugins rule (thin handlers, service boundary) — https://tessl.io/registry/mcollina/fastify-best-practices/files/rules/plugins.md
- LogRocket, Exploring the repository pattern with TypeScript and Node — https://blog.logrocket.com/exploring-repository-pattern-typescript-node
- ADR: Repository pattern with Drizzle ORM — https://spencerjireh.github.io/folionaut/decisions/004-repository-pattern

## Reference (ideas only — full DDD is overkill here)
- Domain-Driven Hexagon (TypeScript) — https://github.com/Sairyss/domain-driven-hexagon

## Grounded in this repo
- `server/AGENTS.md` (one plugin per feature, contracts first, DI container, *.it.test.ts)
- `server/src/modules/agents/{routes,service,repository,helpers}.ts` — reference module
- `server/src/platform/container.ts` (ports resolved lazily, `ContainerOverrides` for tests)
- `server/src/adapters/mocks.ts` (mock per port)
- `server/src/platform/errors.ts` (domain errors)
- Legacy violations found 2026-12-01: `modules/pulls/routes.ts` (17× `container.db`),
  `modules/settings/routes.ts`, `modules/polling/routes.ts`, `modules/workspace/routes.ts`

## Changelog
- 1.0.0 — initial version (Lab 2).
