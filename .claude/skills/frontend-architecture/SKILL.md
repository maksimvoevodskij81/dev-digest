---
name: frontend-architecture
description: "UI architecture of the DevDigest client (Next.js 15 App Router). Use BEFORE creating or moving any file under client/src — new page, component, hook, constant, helper or test — and when reviewing client diffs for misplaced code. Answers: where a file goes, how a component folder is split, where business logic and data access live, naming, where tests live. Does NOT cover hooks rules, state, memoization or RSC details — see react-best-practices and next-best-practices."
version: 1.0.1
---

# Frontend architecture — DevDigest client

Code organization only. For React rules (hooks, state, effects) use `react-best-practices`;
for Next.js file conventions and RSC boundaries use `next-best-practices`.
Sources and rationale: [README.md](README.md).

## Golden rules
1. **Colocate until it hurts.** Code lives next to the only place that uses it.
   Promote it one level up only when a **second** consumer appears.
2. **Pages are thin.** `page.tsx` only reads route params and renders one view component.
3. **No fetch in components.** Data goes `component → src/lib/hooks/* → src/lib/api.ts`.
4. **No hard-coded UI text.** Strings live in `client/messages/en/<area>.json` (next-intl).
5. **Reuse before you write.** UI primitives come from `src/vendor/ui` (`@devdigest/ui`);
   contracts/types from `src/vendor/shared` (`@devdigest/shared`).

## Where does a file go?

| What | Where |
|---|---|
| Route entry | `src/app/<route>/page.tsx` — thin, renders `<XxxView />` |
| Component used by one route | `src/app/<route>/_components/<Name>/` |
| Sub-component used by one component | `<Parent>/_components/<Child>/` (nest, don't flatten) |
| Component used by 2+ routes | `src/components/<kebab-name>/` |
| UI primitive (Button, Badge, Modal…) | `src/vendor/ui/primitives` / `kit` — do not fork; ask before adding |
| App shell config (sidebar nav, shortcuts) | `src/vendor/ui/nav.ts` — app config, editable |
| Server data (queries/mutations) | `src/lib/hooks/<domain>.ts`, exported from `src/lib/hooks/index.ts` |
| HTTP client | `src/lib/api.ts` only |
| App-wide pure utils | `src/lib/<name>.ts` (e.g. `github-urls.ts`, `model-label.ts`) |
| Shared types / Zod contracts | `src/vendor/shared/contracts/` — prefer a NEW file; an additive edit is allowed when made identically in BOTH copies (`server/` + `client/`) in one commit, checked by `server/test/vendor-shared-sync.test.ts` (root `AGENTS.md`) |
| UI strings | `client/messages/en/<area>.json` |

`_` prefix = private folder: Next.js never turns it into a route.

## Component folder anatomy

```
_components/AgentCard/
  AgentCard.tsx        # the component: JSX + wiring only
  AgentCard.test.tsx   # colocated test (vitest + jsdom)
  index.ts             # export { AgentCard, AgentCard as default } from "./AgentCard";
  constants.ts         # static maps, enums, defaults used only here
  helpers.ts           # pure functions (no React, no hooks) — unit-testable
  styles.ts            # export const s = { … } — CSSProperties objects / style fns
  _components/         # private children, same anatomy
```
Only `<Name>.tsx` and `index.ts` are mandatory; add the others when there is content.
Import a component through its folder (`./_components/AgentCard`), never the inner file.

## Where does logic go?
- **Server state** (anything from the API): a React Query hook in `src/lib/hooks/<domain>.ts`.
  Share query keys (`["agents"]`, `["agent", id]`) — reusing a key is free, a new request is not.
  Mutations invalidate the keys they change.
- **Derivations / formatting / business rules**: pure function in `helpers.ts`
  (or `src/lib/` once shared). Test it without rendering.
- **UI-only state** (open/closed, selected tab, draft input): `useState` in the component
  that owns it; lift only to the nearest common parent.
- **Orchestration** (several hooks + handlers for one view): the view component
  (`XxxView`) or a colocated `useXxx` hook in the same folder — not in `page.tsx`.

## Splitting a component
Split when one of these is true — otherwise keep one file:
- the file exceeds ~200 lines or has 2+ independent UI regions (tabs, panels, modals);
- a piece has its own state or data hook;
- a piece is a modal/drawer (always its own `_components/<Name>Modal/`).

## Naming
- Component folders and files: `PascalCase` (`SkillCard/SkillCard.tsx`).
- Shared component folders in `src/components`: `kebab-case` (`run-cost-badge/`).
- Route segments: `kebab-case`, dynamic `[id]`, `[repoId]`.
- Hooks: `useXxx`; query hooks named after the resource (`useSkills`, `useSkill(id)`).
- Constants: `SCREAMING_SNAKE_CASE`; styles object: `s`.
- i18n keys: `<area>.<section>.<key>` matching the file in `messages/en/`.

## Tests
- Next to the code: `<Name>.test.tsx` / `<file>.test.ts`.
- `pnpm test` (vitest + jsdom), fetch is mocked; render with the intl test helper.
- Use `fireEvent` from `@testing-library/react` (user-event is not installed).
- Test pure helpers directly; test components for behaviour the user sees.

## Review checklist (for pr-self-review)
- [ ] New route `page.tsx` has no logic beyond params → view.
- [ ] No `fetch`/`api.*` call inside a component.
- [ ] No string literal rendered to the user outside `messages/en`.
- [ ] Code used by one route is not in `src/components`; code used by 2+ routes is not duplicated.
- [ ] Component folder has `index.ts`; imports go through it.
- [ ] Pure logic sits in `helpers.ts` and has a test.
- [ ] No edits to existing files in `src/vendor/shared`, `src/vendor/ui/primitives` or `src/vendor/ui/kit` (`src/vendor/ui/nav.ts` is app config and may change).

Severity: a violation of rules 3–5 or the vendor rule is **CRITICAL**; misplaced files,
missing tests or `index.ts` are **WARNING**.
