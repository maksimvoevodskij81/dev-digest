# Cross-model review - Project Context plan

Reviewer: `openai/gpt-6.2-sol` via OpenRouter (plan author: Claude Opus 5.5 implementation-planner). Date: 2026-12-08. Input: spec.md + plan.md. Tokens in/out: 19258/1301, cost $0.0611535, 35 s.

## 1. Verdict
**Ship after fixes.**

## 2. Blocking issues
- **T4/T6 — AC-2, AC-8/9, AC-19, AC-29:** A `realpath` check followed by a path-based read can race a symlink swap. The plan also checks excluded directories on the requested path but not on the resolved target. Use a contained, race-safe open; reject excluded target segments and non-regular files; enforce the byte limit during the read. Validate preview membership from the capped metadata list without reading document bodies on a rejected request.
- **T5/T6 — AC-1, AC-4/5:** Comma-splitting breaks configured brace globs, the matcher silently supports only a subset of glob syntax, and `docTypeFor` ignores which configured root matched. Use an unambiguous config format and a validated glob matcher, enforce `.md` even for broad custom globs, and classify by the nearest **matching configured** root.
- **T4/T6/T10/T11 — AC-8, AC-19, AC-22, NF-4:** The plan caps listing reads at 512 KB and substitutes `ceil(bytes/4)`, which is not the specified tokenizer fallback. It also leaves no explicit way to preview an oversized listed file in full. Separate preview and token counting from attachment/run eligibility; define how unreadable counts are reported rather than presenting byte estimates as tokenizer results. Disable new oversized attachments in both UIs without blocking detachment.
- **T1/T3/T6/T7/T9/T10 — AC-13, AC-17, AC-19/21:** Page toggles can create more than 200 attachments, after which the editor cannot round-trip the same set. Replace-all saves can also overwrite a change made from the page or submit a stale draft after a repo switch. Use one consistent mutation contract (deltas or revision-checked replacement), bind drafts to the repo they were loaded for, and test both surfaces editing the same owner.
- **T3/T6/T7 — AC-17, AC-39:** Independent owner and workspace FKs do not guarantee that they belong to the same workspace, and the reusable resolver relies on `linkedSkills(agentId)` without an explicit workspace check. Derive workspace from the owner or enforce same-workspace FKs, authorize the agent and repo before resolving, and add cross-workspace tests. AC-39 needs a service API, not a new HTTP endpoint exposing full document text.
- **T8 — AC-25/26, AC-28, EC-12 and non-goals:** The executor hook lacks an explicit CI/MCP exclusion and assumes `clonePath` points to the synced default-branch checkout. Gate the integration by run source and verify the checkout invariant through the git port. Test a PR that changes the attached doc and confirm the prompt still gets the synced default-branch text.
- **T2/T8/T14 — AC-26/27, AC-32, AC-36:** Changing the shared wrapper can alter existing prompts, and T8 stores source text even when T2 escapes it before insertion. Scope the new escaping to project documents and persist the exact rendered document body from the same renderer used for prompt assembly. Test delimiter-like content against both the prompt and trace, and compare no-context prompts against a pre-change baseline.
- **T5/T8 — AC-33, AC-35/37:** The resolver exception path can emit two Live Log lines, and passing documents to the catch path does not prove cancellation preserves them or that failure traces retain `specs_read`. Centralize trace population across terminal paths, emit one counted summary (including zero counts), and test cancellation after resolution.
- **T10/T11/T14 — AC-11, AC-15/16, AC-36, NF-6/7/8:** Safe Markdown can still auto-load remote images; a focusable preview pane does not make a click-only row keyboard-operable. Use plain text or disable external resource loading in both viewers, provide explicit keyboard-accessible preview controls, and localize new labels, including navigation.
- **T2/T15 — AC-40:** A demo checks citation behavior but the plan never tells the model to cite a project document. Add a trusted instruction, only when context is present, to name the document path when a finding relies on it. Keep the real-LLM demo as the end-to-end check.

## 3. Non-blocking improvements
- **T1:** Fix the contradictory test wording: an older `RunTrace` without `project_context` must parse successfully.
- **T6/T8:** Measure NF-1 at p95 and NF-2 with 20 attachments using the real tokenizer; a single listing timing is not enough.
- **T7/T9:** Freeze the API paths and error contract before parallel client work; add a final integration check against registered routes.
- **T8:** Update existing test fixtures to inject a resolver rather than using missing DB dependencies to exercise the production fallback.

## 4. Things the plan does well
- Repo-agnostic attachment rows avoid storing text or bumping agent and skill versions.
- Per-path run resolution avoids a full clone walk; ordering, deduplication, and skip reasons are explicit.
- Reviewer-core stays pure, and the plan tests that context adds no LLM calls.
- The declared dependency graph is sound, with no parallel owned-path collisions; the two `context.json` edits are sequenced.
