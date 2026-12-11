import type { LLMProvider } from '@devdigest/shared';
import type { EvalFrozenConfig } from '@devdigest/shared/contracts/eval-pipeline.js';
import { reviewPullRequest } from '@devdigest/reviewer-core';
import { parseUnifiedDiff } from '../../platform/diff.js';
import { activeSkillSections } from '../reviews/helpers.js';
import { EVAL_TASK_LINE, EXECUTION_TIMEOUT_MS } from './constants.js';
import { safeErrorMessage } from './redact.js';
import { scoreExecution, type ExecutionScore } from './scoring.js';
import type { FrozenCase } from './helpers.js';

/**
 * One eval execution (case x trial) with FROZEN inputs only (AC-27). Pure application code:
 * no DB, no container. The caller resolves the LLM port and persists the result.
 *
 * Timeout (plan Rev 2 #4): neither the adapters nor reviewer-core can abort a call, so on timeout
 * the execution is recorded as `error: "timeout"`, `checkCancelled` throws to stop any further
 * chunk call, and this function AWAITS the in-flight call (its result is discarded) before it
 * returns. The next trial therefore never overlaps the previous call.
 */

export const TIMEOUT_ERROR = 'timeout';

class ExecutionTimeout extends Error {
  constructor() {
    super(TIMEOUT_ERROR);
    this.name = 'ExecutionTimeout';
  }
}

export interface ExecutionInput {
  llm: LLMProvider;
  config: EvalFrozenConfig;
  case: FrozenCase;
  timeoutMs?: number;
}

export interface ExecutionRecord {
  score: ExecutionScore;
  /** null when unknown (provider does not report it, or the execution errored). */
  costUsd: number | null;
  durationMs: number;
  error: string | null;
  /** Short, redacted text safe to log. Null on success. */
  safeError: string | null;
}

/** Text the model saw that must never leak through an error message (AC-73). */
export function untrustedTexts(config: EvalFrozenConfig, c: FrozenCase): string[] {
  return [c.diff, c.pr_meta.title, c.pr_meta.body, config.system_prompt, ...config.skills.map((s) => s.body)];
}

function prDescription(c: FrozenCase): string {
  return [c.pr_meta.title, c.pr_meta.body]
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n\n');
}

export async function runExecution(input: ExecutionInput): Promise<ExecutionRecord> {
  const { llm, config, case: c } = input;
  const timeoutMs = input.timeoutMs ?? EXECUTION_TIMEOUT_MS;
  const started = Date.now();
  let timedOut = false;

  const call = (async () => {
    const diff = parseUnifiedDiff(c.diff);
    const { sections } = activeSkillSections(
      config.skills.map((s) => ({ name: s.name, version: s.version, body: s.body, enabled: true })),
    );
    const description = prDescription(c);
    return reviewPullRequest({
      systemPrompt: config.system_prompt,
      model: config.model,
      diff,
      llm,
      strategy: config.strategy,
      ...(sections.length > 0 ? { skills: sections } : {}),
      // Title + body are untrusted: reviewer-core wraps and truncates the description.
      ...(description ? { prDescription: description } : {}),
      task: EVAL_TASK_LINE,
      checkCancelled: () => {
        if (timedOut) throw new ExecutionTimeout();
      },
    });
  })();

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => {
      timedOut = true;
      resolve('timeout');
    }, timeoutMs);
  });

  const failed = (error: string): ExecutionRecord => ({
    score: scoreExecution({ expected: c.expected, findings: [], dropped: 0, error }),
    costUsd: null,
    durationMs: Date.now() - started,
    error,
    safeError: error,
  });

  try {
    const outcome = await Promise.race([call, timeout]);
    if (outcome === 'timeout') {
      // Wait for the in-flight call to settle; its result is discarded.
      await call.catch(() => undefined);
      return failed(TIMEOUT_ERROR);
    }
    const kept = outcome.review.findings.map((f) => ({
      file: f.file,
      start_line: f.start_line,
      end_line: f.end_line,
      severity: f.severity,
      category: f.category,
      title: f.title,
    }));
    return {
      score: scoreExecution({ expected: c.expected, findings: kept, dropped: outcome.dropped.length }),
      costUsd: outcome.costUsd,
      durationMs: Date.now() - started,
      error: null,
      safeError: null,
    };
  } catch (err) {
    return failed(safeErrorMessage(err, untrustedTexts(config, c)));
  } finally {
    if (timer) clearTimeout(timer);
  }
}
