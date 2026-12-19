import type { StructuredAttempt } from '@devdigest/shared';
import type { BlastDegradedReason, BlastRadiusResponse } from '@devdigest/shared/contracts/blast.js';
import {
  CachedBrief,
  type BriefDropped,
  type BriefMeta,
  type BriefMissingSource,
  type BriefSpecUsed,
  type PrBriefResponse,
} from '@devdigest/shared/contracts/brief-api.js';
import type { WorkProfile } from '@devdigest/shared/contracts/work-profile.js';
import type { Intent, PrBrief } from '@devdigest/shared/contracts/brief.js';
import type { ResolvedProjectDoc } from '@devdigest/shared/contracts/project-context.js';
import { BRIEF_BUDGET_TOKENS, LOG_PREFIX } from './constants.js';
import type { BriefLog, GroundedBrief } from './types.js';

/** Raw `pr_brief.json` -> CachedBrief, or null when it does not match the current contract (old rows). */
export function parseCached(json: unknown): CachedBrief | null {
  const r = CachedBrief.safeParse(json);
  return r.success ? r.data : null;
}

/** AC-21, AC-25: `stale` only when a cached brief was made for another head SHA. */
export function toResponse(prId: string, currentHeadSha: string, cached: CachedBrief | null): PrBriefResponse {
  return {
    pr_id: prId,
    brief: cached ? cached.brief : null,
    meta: cached ? cached.meta : null,
    current_head_sha: currentHeadSha,
    stale: !!cached && cached.meta.head_sha !== currentHeadSha,
  };
}

/** Compose the stored PrBrief. Missing Intent / Blast become empty placeholders (D7). */
export function assembleBrief(
  intent: Intent | null,
  blast: BlastRadiusResponse | null,
  grounded: Pick<GroundedBrief, 'summary' | 'risks' | 'review_focus'>,
): PrBrief {
  return {
    intent: intent
      ? { intent: intent.intent, in_scope: intent.in_scope, out_of_scope: intent.out_of_scope }
      : { intent: '', in_scope: [], out_of_scope: [] },
    blast: blast
      ? { changed_symbols: blast.changed_symbols, downstream: blast.downstream, summary: blast.summary }
      : { changed_symbols: [], downstream: [], summary: '' },
    risks: { risks: grounded.risks },
    history: { history: [] },
    summary: grounded.summary,
    review_focus: grounded.review_focus,
  };
}

export interface BuildMetaInput {
  headSha: string;
  generatedAt: string;
  provider: string;
  model: string;
  /** Absent only for callers that predate the work profile. */
  profile?: WorkProfile;
  remappedFrom?: { provider: string; model: string } | null;
  attempts: number;
  /** Counted tokens of the first request. */
  inputTokens: number;
  missing: BriefMissingSource[];
  blastReason: BlastDegradedReason | null;
  blastPartial: boolean;
  specsUsed: BriefSpecUsed[];
  truncated: string[];
  dropped: BriefDropped;
}

export function buildMeta(i: BuildMetaInput): BriefMeta {
  return {
    head_sha: i.headSha,
    generated_at: i.generatedAt,
    provider: i.provider,
    model: i.model,
    ...(i.profile === undefined ? {} : { profile: i.profile }),
    ...(i.remappedFrom === undefined ? {} : { remapped_from: i.remappedFrom }),
    attempts: i.attempts,
    input_tokens: i.inputTokens,
    budget_tokens: BRIEF_BUDGET_TOKENS,
    missing: i.missing,
    blast_reason: i.blastReason,
    blast_partial: i.blastPartial,
    specs_used: i.specsUsed,
    truncated: i.truncated,
    dropped: i.dropped,
  };
}

/** AC-34a: text is removed; a doc dropped by the brief budget becomes skipped / over_budget / 0 tokens. */
export function specsUsed(resolved: ResolvedProjectDoc[], droppedByBudget: string[]): BriefSpecUsed[] {
  const dropped = new Set(droppedByBudget);
  return resolved.map((doc) => {
    const { text: _text, ...rest } = doc;
    return dropped.has(doc.path)
      ? { ...rest, status: 'skipped' as const, reason: 'over_budget' as const, tokens: 0 }
      : rest;
  });
}

export interface AttemptLogLine {
  obj: { attempt: number; of: number; outcome: StructuredAttempt['outcome']; tokensIn: number; tokensOut: number; error?: string };
  msg: string;
}

/** AC-27a: one line per real request, e.g. `brief: attempt 2/3 invalid`. */
export function attemptLogLine(a: StructuredAttempt, max: number): AttemptLogLine {
  const obj: AttemptLogLine['obj'] = {
    attempt: a.attempt,
    of: max,
    outcome: a.outcome,
    tokensIn: a.tokensIn,
    tokensOut: a.tokensOut,
  };
  if (a.error !== undefined) obj.error = a.error;
  return { obj, msg: `${LOG_PREFIX}: attempt ${a.attempt}/${max} ${a.outcome}` };
}

export interface AttemptsSummary {
  attempts: number;
  tokensIn: number;
  tokensOut: number;
  lastOutcome: StructuredAttempt['outcome'] | null;
}

export function summarizeAttempts(attempts: StructuredAttempt[]): AttemptsSummary {
  let tokensIn = 0;
  let tokensOut = 0;
  for (const a of attempts) {
    tokensIn += a.tokensIn;
    tokensOut += a.tokensOut;
  }
  return {
    attempts: attempts.length,
    tokensIn,
    tokensOut,
    lastOutcome: attempts.length ? attempts[attempts.length - 1]!.outcome : null,
  };
}

/** AC-28: the summary line. Counts and ids only, never prose. `error` is added only on failure. */
export function briefLogLine(f: Omit<BriefLog, 'calls' | 'budgetTokens'>): { obj: BriefLog; msg: string } {
  const obj: BriefLog = {
    prId: f.prId,
    headSha: f.headSha,
    provider: f.provider,
    model: f.model,
    calls: 1,
    attempts: f.attempts,
    inputTokens: f.inputTokens,
    maxRequestTokens: f.maxRequestTokens,
    budgetTokens: BRIEF_BUDGET_TOKENS,
    tokensIn: f.tokensIn,
    tokensOut: f.tokensOut,
    costUsd: f.costUsd,
    truncated: f.truncated,
    missing: f.missing,
    dropped: f.dropped,
    ok: f.ok,
  };
  if (f.error !== undefined) obj.error = f.error;
  return { obj, msg: `${LOG_PREFIX}: ${f.ok ? 'generated' : 'failed'}` };
}
