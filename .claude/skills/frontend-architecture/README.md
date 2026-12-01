# frontend-architecture — sources

Skill version: 1.0.0 (2026-12-01). Scope: code organization of `client/` only.
Deliberately excludes hooks/state/performance (`react-best-practices`) and
RSC/file-convention details (`next-best-practices`) to avoid duplication.

## Official Next.js docs (App Router)
- Project structure and organization — https://nextjs.org/docs/app/getting-started/project-structure
  (colocation is safe by default; private `_folders`; organize by feature/route)
- Colocation & private folders — https://nextjs.org/docs/app/building-your-application/routing/colocation
- Server/Client composition patterns — https://nextjs.org/docs/app/building-your-application/rendering/composition-patterns
- Data fetching patterns — https://nextjs.org/docs/app/building-your-application/data-fetching/patterns

## Feature-based structure & colocation
- Bulletproof React (project structure, feature folders, no cross-feature imports) — https://github.com/alan2207/bulletproof-react
- Kent C. Dodds, "Colocation" — https://kentcdodds.com/blog/colocation
- Robin Wieruch, React folder structure — https://robinwieruch.de/react-folder-structure
- Josh W. Comeau, file structure (counter-view: group by function) — https://joshwcomeau.com/react/file-structure/

## Separating business logic from UI
- Martin Fowler, Modularizing React Applications with Established UI Patterns — https://www.martinfowler.com/articles/modularizing-react-apps.html
- Jan Kettmann, Path to a cleaner React architecture — business logic separation — https://dev.to/jkettmann/path-to-a-cleaner-react-architecture-part-6-business-logic-separation-221g
- patterns.dev, Container/Presentational pattern (and when it is overkill) — https://patterns.dev/react/presentational-container-pattern

## Considered, not adopted
- Feature-Sliced Design — https://feature-sliced.design — too heavy for this app; only the
  "a feature does not import another feature" rule is borrowed.

## Grounded in this repo
- `client/AGENTS.md` (thin pages, hooks-only data access, next-intl, vendor rules)
- `client/src/app/agents/_components/AgentCard/` (folder anatomy reference)
- `client/src/lib/hooks/agents.ts` (React Query hook pattern)
- `client/INSIGHTS.md` (shared query keys, `@devdigest/ui` reuse, no user-event)

## Changelog
- 1.0.0 — initial version (Lab 2).
- 1.0.1 — vendor/ui rule narrowed to primitives/ and kit/; nav.ts is app config (Lab 2 decision D1).
