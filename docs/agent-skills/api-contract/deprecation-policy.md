---
name: deprecation-policy
description: Use when a PR removes, renames or replaces an endpoint, parameter or response field. Require a deprecation path - keep the old contract, mark it deprecated, and announce a removal date - instead of silent removal.
type: rubric
---

# Deprecation policy

Old contracts are retired in steps, never silently.

## Rules
0. Always a SEPARATE finding, even when breaking-change already reported the removal: say which old
   contract needs an alias/adapter, a Deprecation/Sunset header and a changelog entry.
1. Removing an endpoint/field that clients use, with no prior deprecation in the codebase → CRITICAL.
2. Replacing a contract: the old one must stay working as an alias/adapter for at least one release.
3. Mark the old contract as deprecated where clients can see it:
   - HTTP header `Deprecation: true` and `Sunset: <date>` on the old route, and/or
   - `deprecated: true` in the OpenAPI/zod description, and
   - a changelog entry with the removal date.
4. Log usage of deprecated routes so removal can be planned on data.
5. Missing header/doc on an otherwise kept alias → WARNING.

## Good
```ts
app.get('/api/blog/comments', async (req, reply) => {
  reply.header('Deprecation', 'true').header('Sunset', 'Wed, 01 Apr 2027 00:00:00 GMT');
  req.log.warn({ route: 'legacy-comments' }, 'deprecated route used');
  return listComments(req);       // same behaviour as /api/comments
});
```

## Bad
```ts
// route deleted in this PR, no alias, no Sunset header, no changelog
```
