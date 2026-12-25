import type { AgentPerf, AgentPerfRow, PerfCostSegment } from '@devdigest/shared/contracts/productionize.js';
import { UNKNOWN_MODEL } from './constants.js';
import type { AgentFindingStats, AgentRunStats } from './repository.js';

export interface PerfInput {
  agents: { id: string; name: string; provider: string; model: string }[];
  runStats: AgentRunStats[];
  findingStats: AgentFindingStats[];
  trends: { agentId: string; findingsCount: number }[];
  costByModel: { model: string | null; cost: number }[];
  period: { from: Date; to: Date };
}

const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
const byValueDesc = (a: PerfCostSegment, b: PerfCostSegment) => b.value - a.value;

/** Pure: the aggregated rows of one period become the AgentPerf response. */
export function buildAgentPerf(input: PerfInput): AgentPerf {
  const runs = new Map(input.runStats.map((r) => [r.agentId, r]));
  const fnd = new Map(input.findingStats.map((f) => [f.agentId, f]));
  const trend = new Map<string, number[]>();
  for (const x of input.trends) trend.set(x.agentId, [...(trend.get(x.agentId) ?? []), x.findingsCount]);

  const rows: AgentPerfRow[] = input.agents.map((a) => {
    const r = runs.get(a.id);
    const f = fnd.get(a.id);
    const n = r?.runs ?? 0;
    const priced = r?.pricedRuns ?? 0;
    const total = priced > 0 ? (r?.totalCost ?? null) : null;
    const accepted = f?.accepted ?? 0;
    const dismissed = f?.dismissed ?? 0;
    const decided = accepted + dismissed;
    return {
      agent_id: a.id,
      agent_name: a.name,
      provider: a.provider,
      model: a.model,
      runs: n,
      findings_total: f?.total ?? 0,
      accepted,
      dismissed,
      accept_rate: ratio(accepted, decided),
      dismiss_rate: ratio(dismissed, decided),
      avg_findings_per_run: n > 0 ? (f?.total ?? 0) / n : null,
      total_cost_usd: total,
      avg_cost_usd: total === null ? null : total / priced,
      avg_latency_ms: r?.avgLatencyMs ?? null,
      last_run_at: r?.lastRunAt ? r.lastRunAt.toISOString() : null,
      findings_by_severity: { CRITICAL: f?.critical ?? 0, WARNING: f?.warning ?? 0, SUGGESTION: f?.suggestion ?? 0 },
      trend: trend.get(a.id) ?? [],
      unsuccessful_runs: r?.unsuccessful ?? 0,
      priced_runs: priced,
      decided,
    };
  });

  // most active: most runs, then later last run, then name
  const active = rows
    .filter((r) => r.runs > 0)
    .sort(
      (a, b) =>
        b.runs - a.runs ||
        Date.parse(b.last_run_at ?? '') - Date.parse(a.last_run_at ?? '') ||
        a.agent_name.localeCompare(b.agent_name),
    );

  const pricedRuns = rows.reduce((s, r) => s + r.priced_runs, 0);
  const accepted = rows.reduce((s, r) => s + r.accepted, 0);
  const decided = rows.reduce((s, r) => s + r.decided, 0);
  const totalCost = pricedRuns > 0 ? rows.reduce((s, r) => s + (r.total_cost_usd ?? 0), 0) : null;

  const models = new Map<string, number>();
  for (const m of input.costByModel) {
    const label = m.model || UNKNOWN_MODEL;
    models.set(label, (models.get(label) ?? 0) + m.cost);
  }

  return {
    summary: {
      runs: rows.reduce((s, r) => s + r.runs, 0),
      total_cost_usd: totalCost,
      avg_accept_rate: ratio(accepted, decided),
      most_active_agent: active[0]?.agent_name ?? null,
      most_active_runs: active[0]?.runs ?? null,
      priced_runs: pricedRuns,
      accepted,
      decided,
    },
    period: { from: input.period.from.toISOString(), to: input.period.to.toISOString() },
    agents: rows,
    cost_by_agent: rows
      .filter((r) => r.total_cost_usd !== null)
      .map((r) => ({ label: r.agent_name, value: r.total_cost_usd! }))
      .sort(byValueDesc),
    cost_by_model: [...models].map(([label, value]) => ({ label, value })).sort(byValueDesc),
  };
}
