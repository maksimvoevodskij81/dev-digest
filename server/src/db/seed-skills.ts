/**
 * Demo skill catalog for the seed (spec §4.5). Plain markdown rules — text
 * only, nothing here is ever executed. Each has a directive description and a
 * body with rules plus a good/bad example.
 */

export interface SeedSkill {
  name: string;
  description: string;
  type: 'rubric' | 'convention' | 'security' | 'custom';
  enabled: boolean;
  body: string;
}

const PR_QUALITY_RUBRIC = `# PR quality rubric

Score the pull request against these rules and cite the rule in every finding.

## Rules
1. **One purpose per PR.** Unrelated refactors mixed with a feature are a WARNING.
2. **Names say what, not how.** Flag vague names (\`data\`, \`tmp\`, \`handle2\`) in new code.
3. **Errors are handled where they can be acted on.** An empty \`catch {}\` is a WARNING.
4. **No dead code.** Commented-out blocks and unused exports added by the PR are a SUGGESTION.
5. **Public behaviour change ⇒ test change.** Missing tests for a changed branch is a WARNING.

## Example
Bad:
\`\`\`ts
try { await save(order); } catch {}
\`\`\`
Good:
\`\`\`ts
try {
  await save(order);
} catch (err) {
  logger.error({ err, orderId: order.id }, 'order save failed');
  throw err;
}
\`\`\`
`;

const NO_THEN_CHAINS = `# No .then() chains

Use \`async\`/\`await\` instead of promise \`.then()\` / \`.catch()\` chains in new code.

## Rules
- Flag any new \`.then(\` chain longer than one step as a SUGGESTION.
- Flag a \`.then()\` without a \`.catch()\` / surrounding \`try\` as a WARNING (unhandled rejection).
- Do not flag \`Promise.all([...])\` itself — only how its result is consumed.

## Example
Bad:
\`\`\`ts
fetchUser(id).then((u) => loadOrders(u.id)).then((orders) => render(orders));
\`\`\`
Good:
\`\`\`ts
const user = await fetchUser(id);
const orders = await loadOrders(user.id);
render(orders);
\`\`\`
`;

const SECRET_LEAKAGE_GATE = `# Secret leakage gate

Block the merge when a credential enters the repository or the logs.

## Rules
- A literal API key, token, password or private key in an added line is CRITICAL
  (patterns: \`sk_live_\`, \`AKIA\`, \`ghp_\`, \`-----BEGIN PRIVATE KEY-----\`, \`password = "…"\`).
- Logging a full request, headers or config object that can contain secrets is a WARNING.
- A \`.env\` file or credentials file added to the diff is CRITICAL.
- Suggest: move to env / secret manager **and rotate** the leaked value.

## Example
Bad:
\`\`\`ts
const stripe = new Stripe('sk_live_51H...');
logger.info({ headers: req.headers }, 'incoming');
\`\`\`
Good:
\`\`\`ts
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
logger.info({ path: req.url }, 'incoming');
\`\`\`
`;

const LETHAL_TRIFECTA = `# Lethal trifecta

Flag code that gives one LLM/agent path all three of:
1. access to **private data**,
2. exposure to **untrusted content** (user input, web pages, PR text, emails),
3. a way to **communicate externally** (HTTP calls, email, writing to a public place).

## Rules
- All three in one flow is CRITICAL — an injected instruction can exfiltrate data.
- Two of three plus a TODO to add the third is a WARNING.
- Suggest breaking one leg: no external egress, or no private data, or a human approval step.

## Example
Bad:
\`\`\`ts
const answer = await llm.chat(\`Summarise: \${webPage}\`, { tools: [readCustomerDb, httpPost] });
\`\`\`
Good:
\`\`\`ts
const answer = await llm.chat(\`Summarise: \${wrapUntrusted(webPage)}\`, { tools: [] });
\`\`\`
`;

const PHANTOM_API_GATE = `# Phantom API gate

Catch calls to functions, methods or endpoints that do not exist (often hallucinated).

## Rules
- A call to a symbol that is not defined in the diff, the repo or a declared dependency is a WARNING.
- A method on a well-known library that does not exist in its API is a WARNING
  (e.g. \`array.flatMapDeep\`, \`fs.readFileAsync\`).
- Only report what you can point to; when unsure, say so in the rationale.

## Example
Bad:
\`\`\`ts
const data = await fs.readFileAsync(path, 'utf8');
\`\`\`
Good:
\`\`\`ts
const data = await fs.promises.readFile(path, 'utf8');
\`\`\`
`;

const TEST_COVERAGE_NUDGE = `# Test coverage nudge

Use when a PR changes behaviour: nudge for the missing test, not for coverage numbers.

## Rules
- A new branch (\`if\`, \`switch\` case, early \`return\`/\`throw\`) with no test touching it is a SUGGESTION.
- A bug fix without a regression test is a WARNING.
- Do not ask for tests of pure type changes, renames or generated code.

## Example
Bad (only the happy path):
\`\`\`ts
it('charges the card', async () => { expect(await charge(100)).toBe('ok'); });
\`\`\`
Good:
\`\`\`ts
it('rejects a negative amount', async () => {
  await expect(charge(-1)).rejects.toThrow('amount');
});
\`\`\`
`;

export const SEED_SKILLS: SeedSkill[] = [
  {
    name: 'pr-quality-rubric',
    description: 'Use when scoring any PR: one purpose, clear names, handled errors, tests for changed behaviour.',
    type: 'rubric',
    enabled: true,
    body: PR_QUALITY_RUBRIC,
  },
  {
    name: 'no-then-chains',
    description: 'Use on TypeScript/JavaScript diffs: prefer async/await over .then() chains.',
    type: 'convention',
    enabled: true,
    body: NO_THEN_CHAINS,
  },
  {
    name: 'secret-leakage-gate',
    description: 'Use on every diff: block hardcoded credentials and secrets written to logs.',
    type: 'security',
    enabled: true,
    body: SECRET_LEAKAGE_GATE,
  },
  {
    name: 'lethal-trifecta',
    description: 'Use when code wires an LLM/agent: flag private data + untrusted input + external egress together.',
    type: 'security',
    enabled: true,
    body: LETHAL_TRIFECTA,
  },
  {
    name: 'phantom-api-gate',
    description: 'Use to catch calls to functions or library methods that do not exist.',
    type: 'security',
    enabled: false,
    body: PHANTOM_API_GATE,
  },
  {
    name: 'test-coverage-nudge',
    description: 'Use when a PR changes behaviour: ask for the missing test of a new branch or bug fix.',
    type: 'custom',
    enabled: true,
    body: TEST_COVERAGE_NUDGE,
  },
];

/** Skills linked to the seeded Security Reviewer, in prompt order. */
export const SECURITY_REVIEWER_SKILLS = [
  'pr-quality-rubric',
  'secret-leakage-gate',
  'lethal-trifecta',
] as const;
