/**
 * Compact, structured verdicts. The agent pays tokens for every field, so the
 * answer keeps what a reviewer acts on and drops UI-only data.
 */
import type { BlastRadius, Finding, Review } from './types.js';

const SEVERITY_ORDER = ['CRITICAL', 'WARNING', 'SUGGESTION'];
const MAX_TEXT = 300;

const clip = (s: string | null | undefined) =>
  !s ? undefined : s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}…` : s;

export interface CompactVerdict {
  agent: string;
  run_id: string | null;
  verdict: string | null;
  score: number | null;
  summary: string | undefined;
  counts: Record<string, number>;
  findings: {
    severity: string;
    title: string;
    location: string;
    why: string | undefined;
    fix: string | undefined;
    confidence: number;
  }[];
}

export function compactReview(review: Review): CompactVerdict {
  const active = review.findings.filter((f) => !f.dismissed_at);
  const sorted = [...active].sort(
    (a, b) => rank(a) - rank(b) || b.confidence - a.confidence,
  );
  const counts: Record<string, number> = { CRITICAL: 0, WARNING: 0, SUGGESTION: 0 };
  for (const f of active) counts[f.severity] = (counts[f.severity] ?? 0) + 1;
  return {
    agent: review.agent_name,
    run_id: review.run_id,
    verdict: review.verdict,
    score: review.score,
    summary: clip(review.summary),
    counts,
    findings: sorted.map((f) => ({
      severity: f.severity,
      title: f.title,
      location: f.start_line === f.end_line ? `${f.file}:${f.start_line}` : `${f.file}:${f.start_line}-${f.end_line}`,
      why: clip(f.rationale),
      fix: clip(f.suggestion),
      confidence: f.confidence,
    })),
  };
}

function rank(f: Finding): number {
  const i = SEVERITY_ORDER.indexOf(f.severity);
  return i === -1 ? SEVERITY_ORDER.length : i;
}

/** External reviews (Copilot etc.) have source set and agent_id null: they are not Mason agents. */
export const isDevdigestReview = (r: Review): boolean => !r.source || r.source === 'devdigest';

/** Newest review per agent: re-runs of the same agent must not double-count. */
export function latestPerAgent(reviews: Review[]): Review[] {
  const byAgent = new Map<string, Review>();
  for (const r of reviews.filter(isDevdigestReview)) {
    const prev = byAgent.get(r.agent_id);
    if (!prev || r.created_at > prev.created_at) byAgent.set(r.agent_id, r);
  }
  return [...byAgent.values()];
}

export interface CompactBlast {
  summary: string;
  stats: BlastRadius['stats'];
  degraded: boolean;
  reason: string | null;
  symbols: { symbol: string; callers: string[]; endpoints: string[]; crons: string[] }[];
  no_callers: string[];
  limit: number;
}

/** Keeps the route's order and numbers: no re-sorting, no re-counting. */
export function compactBlast(b: BlastRadius): CompactBlast {
  const withCallers = new Set(b.downstream.filter((d) => d.callers.length > 0).map((d) => d.symbol));
  const no_callers = [...new Set(b.changed_symbols.map((s) => s.name))].filter((n) => !withCallers.has(n));
  return {
    summary: b.summary,
    stats: b.stats,
    degraded: b.degraded,
    reason: b.reason,
    symbols: b.downstream.map((d) => ({
      symbol: d.symbol,
      callers: d.callers.map((c) => `${c.file}:${c.line} (${c.name})`),
      endpoints: d.endpoints_affected,
      crons: d.crons_affected,
    })),
    no_callers,
    limit: b.max_callers_per_symbol,
  };
}
