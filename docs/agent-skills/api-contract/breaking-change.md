---
name: breaking-change
description: Use when a PR touches route definitions, handlers, request/response schemas or shared contracts. Flag any change that breaks existing API clients - removed or renamed endpoints, methods, params or fields.
type: rubric
---

# Breaking change

A change is **breaking** when a client that worked before the PR fails after it, without
the client changing anything.

## Breaking (report as CRITICAL)
- Endpoint removed, renamed or moved (`POST /api/blog/add-comment` → `POST /api/comments`).
- HTTP method changed (`GET` → `POST`).
- Path or query parameter renamed, removed, or made required.
- Request body field made required, renamed, or its type narrowed (`string` → `uuid`).
- Response field removed or renamed; status code of a success path changed.
- Error shape changed (`{ error: { code } }` → `{ message }`).

## Not breaking (no finding, or SUGGESTION)
- New optional request field; new response field; new endpoint.

## Rules
1. Compare the routes and schemas before/after in the diff; list every removed/renamed item.
2. One finding per broken contract, naming the endpoint and the exact change.
3. If the PR keeps the old route as an alias or documents a version bump, downgrade to WARNING
   and refer to `deprecation-policy` / `semver-discipline`.

## Good
```ts
app.post('/api/comments', handler);
app.post('/api/blog/add-comment', handler); // kept as deprecated alias until v3
```

## Bad
```ts
- app.post('/api/blog/add-comment', addComment);
- app.get('/api/blog/comments', listComments);
+ app.post('/api/comments', addComment);   // old routes removed: every client breaks
```
