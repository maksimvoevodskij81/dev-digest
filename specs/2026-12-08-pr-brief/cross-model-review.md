# Cross-model review - PR Brief plan

Reviewer: `openai/gpt-6.2-sol` via OpenRouter (plan author: Claude Opus 5.5 implementation-planner). Date: 2026-12-08. Input: spec.md + plan.md. Tokens in/out: 27353/1379, cost $0.082171, 32 s.

**Verdict: ship after fixes.**

### Blocking issues

| Task / AC | What’s wrong → Fix |
|---|---|
| T3, T6, T8 — AC-27, AC-27a, AC-28, AC-32, AC-39, AC-44 | `maxRetries: 2` doesn’t constrain transport/SDK retries, the budget check covers only the initial prompt, and reconstructed logs lose attempts on provider errors. Give the brief a validation-only repair policy: one `completeStructured` invocation, no transport retries, at most three provider requests, ≤8,000 tokens on each actual request including repair text, and one 60s deadline. Log actual attempts and available usage, including on failure. Test at the adapter boundary, not just with a service mock; assign ownership for any adapter changes. |
| T5 — AC-20, AC-22, AC-26 | The read query specifies a workspace predicate but omits the PR-ID predicate. Filter on both and test two cached PRs in the same workspace. |
| T8 — AC-22, AC-25, AC-46 | The flow doesn’t say when the shared promise is installed, and reading the head before fetching facts doesn’t bind those facts to that SHA. Install the promise immediately after authorization, before any further `await`; use shared coordination if deployed across workers. Generate from a head-consistent snapshot and reread the current head for the POST response so a mid-flight push returns `stale: true`. Test both races. |
| T1, T2, T4 — AC-39, AC-40, AC-41, AC-42 | The model schema accepts `line: 0`, and backslash rewriting can turn an invented path into a valid one. Validate `line >= 1` before grounding, use one exact prefix-only normalizer, and include cap removals in `dropped` as expected by the verification hints. Retain the first hunk’s new-side start separately from its searchable range; a zero-count hunk isn’t the same as no hunk. |
| T7 — AC-34, AC-34a, AC-35 | The `getDocContent` workaround can leave a document skipped because of the PC budget or the content endpoint’s truncation. Expose an unbudgeted mode on the same review-run resolver, preserve its ordering and skip reasons, and apply only the brief budget. Add the PC dependency and ownership explicitly. |
| T2, T8 — AC-30, AC-38 (D11) | `parseReferences` puts URLs ahead of `#N`, so “first result” isn’t necessarily the first reference in the description. Reuse Intent’s recognition rules but select by source position; test a `#N` before a URL. |
| T3 — AC-49 | Specs bypass the explicit delimiter escaping applied to other sections. Ensure `renderProjectDoc` safely encodes both path and text under the same delimiter rules, and test delimiter-like content in both. |
| T10, T12, T13 — AC-11, AC-14, AC-15, AC-17 | A `FileCard` can’t open a parent group that hasn’t mounted it. Open the target group explicitly, wait for the file to render, then scroll and mark it. Resolve navigation to the actual diff path so the membership check and row lookup agree. |
| T11–T13 — AC-20, AC-24, AC-25 | The GET is owned by Overview, so direct diff links skip it. `setQueryData` alone can also be overwritten by an older GET and doesn’t refresh staleness. Own the query at page level; cancel superseded reads, seed the POST response, then revalidate with GET. |

### Non-blocking improvements

- Test the irreducible over-budget case explicitly: preserve title, Intent, and totals, and fail before calling the provider. Don’t call it unreachable.
- Exercise the rate limit with valid POSTs and separate client identities, not only malformed UUIDs.
- Pass the already-loaded latest review into the card rather than assuming a second query observer won’t refetch.

### Things the plan does well

- Extracts only hunk headers and tests that patch-body markers never reach the prompt.
- Keeps GET read-only and preserves the previous brief on generation failure.
- Separates prompt building and grounding into testable units and renders model prose as plain text.
- Sequences the known PC-T7 file overlaps and keeps the two shared contract copies in sync.
