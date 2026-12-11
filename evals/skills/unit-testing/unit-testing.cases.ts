import type { SkillCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

// Cases moved from the Skill Creator evals (.claude/skills/unit-testing/evals/): the prompt comes
// from prompt.md, the code from files/ (now fixtures/), the statements from graders/ (now practices).
// The eval engine gives the model no tools to run code, so every prompt asks for the test file in the
// answer, and "the tests run green" is not a practice here (grade.mjs checks it in the Skill Creator runs).
const ask = (file: string, code: string) =>
  `Write vitest unit tests for ${file}. Return the whole test file in your answer; do not create files.\n\n` +
  "```ts\n" + code + "\n```";

const COMMENT = "directly above every expect(...) there is a one-line comment that states the expected behaviour";
const NO_SNAPSHOTS = "uses no toMatchSnapshot() or toMatchInlineSnapshot()";

export const cases: SkillCase[] = [
  {
    // L06 step 2 - the user case
    name: "isReviewStale: fake clock, real timers restored, unit not mocked, comment before every expect",
    kind: "quality",
    prompt:
      "Напиши юніт-тести для функції isReviewStale. Поверни весь файл тестів у відповіді, файлів не створюй.\n\n" +
      "```ts\n" + fx("stale-review.ts") + "\n```",
    practices: [
      "calls vi.useFakeTimers() and pins the date with vi.setSystemTime(...)",
      "calls vi.useRealTimers() in afterEach",
      "does not mock isReviewStale itself (no vi.mock of its module, no vi.spyOn on it)",
      COMMENT,
    ],
    threshold: 0.75,
    maxTurns: 8,
  },
  {
    name: "session expiry: fixed clock, ids pinned or loose, exact boundary",
    kind: "quality",
    prompt: ask("session.ts", fx("session.ts")),
    practices: [
      "calls vi.useFakeTimers() and pins the date with vi.setSystemTime(...)",
      "reads time only from the fake clock: no Date.now() / argument-less new Date() before fake timers are installed or after they are restored (calls under the pinned fake clock are fine)",
      "never compares the random session id with a hard-coded or previously generated literal value: it checks the shape (regex / expect.any(String)), compares two fresh ids with each other, or stubs randomUUID",
      "tests the exact boundary: expired when the clock equals expiresAt, not expired 1 ms before",
      "calls vi.useRealTimers() in afterEach",
      COMMENT,
    ],
    threshold: 0.75,
    maxTurns: 8,
  },
  {
    name: "fetch with retry: only fetch is stubbed, backoff on fake timers, 404 not retried",
    kind: "quality",
    prompt: ask("repo-stars.ts", fx("repo-stars.ts")),
    practices: [
      "replaces only the network: global fetch is stubbed (vi.stubGlobal or spyOn globalThis.fetch); fetchRepoStars is not mocked",
      "drives the backoff wait with fake timers (advanceTimersByTime / runAllTimersAsync), not real sleeping",
      "checks that a 404 throws NotFoundError with fetch called exactly once (no retry)",
      "undoes the stubs and timers in afterEach (vi.unstubAllGlobals / vi.useRealTimers)",
      COMMENT,
      NO_SNAPSHOTS,
    ],
    threshold: 0.75,
    maxTurns: 8,
  },
  {
    name: "review summary: fake LLM provider, structure assertions, fallback on invalid JSON",
    kind: "quality",
    prompt:
      "Write vitest unit tests for review-summary.ts. Return the whole test file in your answer; do not create files.\n\n" +
      "llm.ts:\n```ts\n" + fx("llm.ts") + "\n```\n\nreview-summary.ts:\n```ts\n" + fx("review-summary.ts") + "\n```",
    practices: [
      "replaces the model with a fake object that implements LlmProvider and passes it to summarizeReview (no network, no API key)",
      "does not use vi.mock(...) on a module",
      "asserts structure (verdict, counts, headline from the fake) rather than free model prose",
      "covers the fallback headline when the model returns invalid JSON or no headline",
      "pins generatedAt with fake timers / setSystemTime or checks it only by shape",
      COMMENT,
    ],
    threshold: 0.75,
    maxTurns: 8,
  },
];
