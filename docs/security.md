# Security baseline

What runs automatically, and which known advisories we accept on purpose.

## Checks

| Where | What | Fails when |
|---|---|---|
| CI `security.yml`, job `audit` | `pnpm audit --prod --audit-level=high` in `server/` and `client/` | a new high or critical advisory in a production dependency |
| CI `security.yml`, job `secrets` | gitleaks over the commits of the PR; `.gitleaks.toml` allows only exact fake values used by tests and eval cases (add a new one there, anchored, when a redaction test needs it) | a key or token is committed |
| GitHub | secret scanning (repo setting) | a known provider key is pushed |
| Dependabot `.github/dependabot.yml` | weekly update PRs for server, client, reviewer-core; monthly for Actions | - |
| PR review loop | DevDigest Security Reviewer (work repos: Anthropic; personal: OpenRouter). If it cannot run, an Opus security review replaces it, and the PR says so | - |

## Accepted advisories

Highs are listed in `pnpm.auditConfig.ignoreGhsas` of the package (remove the entry when the fix lands). Moderates do not fail CI (`--audit-level=high`), so they are only listed here.

| Advisory | Package | Why accepted | Way out |
|---|---|---|---|
| GHSA-mrhx-c7xc-m3w5 (high) | zod 3.25 (server, client; also reviewer-core, mcp-server, agent-runner) | Out-of-memory on a very large array that fails validation. The API binds to 127.0.0.1 by default (`server/src/platform/config.ts`, `server.ts` warns otherwise), so only the local user can send requests; zod also parses LLM output and GitHub data, whose size is bounded by max tokens and the GitHub API. The fix exists only in zod 4. | zod 3 -> 4 migration in every package (backlog) |
| GHSA-8f24-v5vv-gm5j (moderate) | next-intl 3.26 (client) | Open redirect in the next-intl routing middleware. The client uses no next-intl middleware or navigation helpers. | next-intl 4 upgrade |
| GHSA-4c35-wcg5-mm9h (moderate) | next-intl 3.26 (client) | Prototype pollution only with `experimental.messages.precompile`, which the client does not set. | next-intl 4 upgrade |

Fixed by override (package.json `pnpm.overrides`): dompurify >= 3.5.0 (via mermaid, client), semver >= 7.8.6 (via dependency-cruiser, server).

## Routing guard

Work code must never reach OpenRouter. A repo is work for LLM routing when its owner, its fork parent (AC-2a) or its fork root (AC-2b) is a work owner; an unknown fork state is treated as work. Spec: `specs/2026-12-19-per-owner-routing/spec.md`.
