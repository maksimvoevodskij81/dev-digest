# Agent skills (Lab 2)

Markdown skills for the two reviewer agents built in Lab 2. Each file has frontmatter
(`name`, `description`, `type`) that DevDigest's **Skills → Add Skill → Import from file**
reads, so any file here can be imported as-is (`.md`, or zipped into a `.zip`).

| Agent | System prompt | Skills |
|---|---|---|
| Test Quality Reviewer | [../agent-prompts/test-quality-reviewer.md](../agent-prompts/test-quality-reviewer.md) | [untested-branches](test-quality/untested-branches.md) · [missing-edge-cases](test-quality/missing-edge-cases.md) · [over-mocking](test-quality/over-mocking.md) · [flaky-tests](test-quality/flaky-tests.md) |
| API Contract Reviewer | [../agent-prompts/api-contract-reviewer.md](../agent-prompts/api-contract-reviewer.md) | [breaking-change](api-contract/breaking-change.md) · [response-schema](api-contract/response-schema.md) · [semver-discipline](api-contract/semver-discipline.md) · [deprecation-policy](api-contract/deprecation-policy.md) |

The system prompts are **deliberately generic**: the domain knowledge lives in the skills,
so running a review without skills and then with skills shows what the skills add.

Writing rules used for every skill:
- **Description is directive** — "Use when … Flag …": it tells the agent when the skill applies.
- **Body** = numbered rules + severity guidance + a **Good / Bad** example.
- One concern per skill, short enough to keep the prompt cheap (check the token badge in the run trace).

Plan for the demo (crit 16): create most skills with **Create from scratch** (paste the body),
and import at least one (e.g. `deprecation-policy.md`) with **Import from file**.
