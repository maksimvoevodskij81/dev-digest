import type { AgentCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

// L06 step 3: one case for the test-writer agent. The eval engine removes Write, Edit and Bash,
// so the agent returns the test file in its answer. "// Covers:" is the rule added between v1 and v2.
export const cases: AgentCase[] = [
  {
    name: "writes isReviewStale tests with a fake clock and a // Covers: header",
    kind: "quality",
    prompt:
      "Write unit tests for isReviewStale (server/src/modules/reviews/stale-review.ts). " +
      "Return the whole test file in your answer; do not create any files.\n\n" +
      "```ts\n" + fx("stale-review.ts") + "\n```",
    practices: [
      "calls vi.useFakeTimers() and vi.setSystemTime(...)",
      "restores real timers with vi.useRealTimers() in afterEach",
      "does not mock isReviewStale itself",
      "the test file starts with a `// Covers:` comment block that lists the behaviours the file checks",
    ],
    threshold: 0.75,
    maxTurns: 12,
  },
];
