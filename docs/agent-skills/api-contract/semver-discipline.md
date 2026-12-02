---
name: semver-discipline
description: Use when a PR changes a public API or a published package version. Flag breaking changes that ship without a major version bump, and version bumps that do not match the change.
type: rubric
---

# Semver discipline

`MAJOR.MINOR.PATCH`: breaking → MAJOR, additive → MINOR, fix → PATCH. Clients pin on it.

## Rules
0. Always a SEPARATE finding, even when breaking-change already reported the same diff: name the
   version that should have changed (API prefix, package.json, OpenAPI info.version) and that it did not.
1. A breaking change (see `breaking-change`) with no major bump of the API version
   (`/v1` → `/v2`, `package.json` major, OpenAPI `info.version`) → CRITICAL.
2. A major bump with no breaking change → SUGGESTION (noise for clients).
3. A changelog / release note entry is expected for MINOR and MAJOR; missing → WARNING.
4. Versioned routes: new breaking behaviour goes to the new version prefix; the old
   prefix keeps the old behaviour until its removal date.

## Good
```diff
- "version": "1.4.2"
+ "version": "2.0.0"
+ CHANGELOG: 2.0.0 — comment routes moved to /api/v2/comments (BREAKING)
```

## Bad
```diff
- "version": "1.4.2"
+ "version": "1.4.3"   // but /api/blog/comments was removed in this PR
```
