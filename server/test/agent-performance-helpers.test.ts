import { describe, it, expect } from 'vitest';
import { buildAgentPerf, type PerfInput } from '../src/modules/agent-performance/helpers.js';

const period = { from: new Date('2026-12-01T00:00:00Z'), to: new Date('2026-12-31T00:00:00Z') };
const agent = (id: string, name: string) => ({ id, name, provider: 'openai', model: 'm' });
const run = (agentId: string, runs: number, last: string, over: object = {}) => ({
  agentId, runs, unsuccessful: 0, pricedRuns: runs, totalCost: runs * 0.5, avgLatencyMs: 1000, lastRunAt: new Date(last), ...over,
});
const base = (over: Partial<PerfInput> = {}): PerfInput => ({
  agents: [agent('a', 'Alpha'), agent('b', 'Beta'), agent('c', 'Idle')],
  runStats: [], findingStats: [], trends: [], costByModel: [], period, ...over,
});

describe('buildAgentPerf', () => {
  it('agents without runs stay with null metrics', () => {
    const out = buildAgentPerf(base());
    const idle = out.agents[2]!;
    // no runs: counts are 0, every average, rate and cost is null (never a fake zero)
    expect(idle).toMatchObject({ runs: 0, avg_cost_usd: null, total_cost_usd: null, accept_rate: null, avg_latency_ms: null, last_run_at: null, trend: [] });
    expect(out.summary).toMatchObject({ runs: 0, total_cost_usd: null, avg_accept_rate: null, most_active_agent: null, most_active_runs: null });
  });

  it('rates use accepted+dismissed as denominator; summary is pooled, not a mean of rates', () => {
    const out = buildAgentPerf(base({
      runStats: [run('a', 1, '2026-12-10T00:00:00Z'), run('b', 1, '2026-12-11T00:00:00Z')],
      findingStats: [
        { agentId: 'a', total: 3, accepted: 1, dismissed: 0, critical: 1, warning: 1, suggestion: 1 },
        { agentId: 'b', total: 9, accepted: 3, dismissed: 5, critical: 0, warning: 0, suggestion: 9 },
      ],
    }));
    // a: 1/1 = 1, b: 3/8. pooled = 4/9, a mean of rates would be 0.6875
    expect(out.agents[0]!.accept_rate).toBe(1);
    expect(out.agents[1]).toMatchObject({ decided: 8, accept_rate: 3 / 8, dismiss_rate: 5 / 8 });
    expect(out.summary).toMatchObject({ accepted: 4, decided: 9, avg_accept_rate: 4 / 9 });
  });

  it('avg cost divides by runs with a known cost; all unknown gives null', () => {
    const out = buildAgentPerf(base({
      runStats: [run('a', 4, '2026-12-10T00:00:00Z', { pricedRuns: 2, totalCost: 1 }), run('b', 2, '2026-12-10T00:00:00Z', { pricedRuns: 0, totalCost: null })],
    }));
    // a: $1 over 2 priced runs of 4 = 0.5; b has no known cost
    expect(out.agents[0]).toMatchObject({ avg_cost_usd: 0.5, priced_runs: 2, total_cost_usd: 1 });
    expect(out.agents[1]).toMatchObject({ avg_cost_usd: null, total_cost_usd: null });
    expect(out.summary).toMatchObject({ total_cost_usd: 1, priced_runs: 2 });
  });

  it('tie on runs goes to the later last run, then to the name', () => {
    const later = buildAgentPerf(base({ runStats: [run('a', 2, '2026-12-10T00:00:00Z'), run('b', 2, '2026-12-12T00:00:00Z')] }));
    // same runs: Beta ran later
    expect(later.summary).toMatchObject({ most_active_agent: 'Beta', most_active_runs: 2 });
    const byName = buildAgentPerf(base({ runStats: [run('a', 2, '2026-12-10T00:00:00Z'), run('b', 2, '2026-12-10T00:00:00Z')] }));
    // same runs and same last run: Alpha comes first by name
    expect(byName.summary.most_active_agent).toBe('Alpha');
  });

  it('both cost splits add up to total cost; only priced segments, sorted desc', () => {
    const out = buildAgentPerf(base({
      runStats: [run('a', 2, '2026-12-10T00:00:00Z', { totalCost: 0.25 }), run('b', 1, '2026-12-10T00:00:00Z', { totalCost: 0.75 }), run('c', 1, '2026-12-10T00:00:00Z', { pricedRuns: 0, totalCost: null })],
      costByModel: [{ model: 'x', cost: 0.5 }, { model: null, cost: 0.4 }, { model: 'y', cost: 0.1 }],
    }));
    // total is 1.0; the unpriced agent has no segment
    expect(out.summary.total_cost_usd).toBeCloseTo(1);
    expect(out.cost_by_agent).toEqual([{ label: 'Beta', value: 0.75 }, { label: 'Alpha', value: 0.25 }]);
    expect(out.cost_by_model.map((s) => s.label)).toEqual(['x', 'unknown', 'y']);
    const sum = (s: { value: number }[]) => s.reduce((a, b) => a + b.value, 0);
    expect(sum(out.cost_by_agent)).toBeCloseTo(out.summary.total_cost_usd!);
    expect(sum(out.cost_by_model)).toBeCloseTo(out.summary.total_cost_usd!);
  });

  it('period is ISO strings and trend keeps the given order', () => {
    const out = buildAgentPerf(base({ trends: [{ agentId: 'a', findingsCount: 3 }, { agentId: 'a', findingsCount: 1 }] }));
    expect(out.period).toEqual({ from: '2026-12-01T00:00:00.000Z', to: '2026-12-31T00:00:00.000Z' });
    expect(out.agents[0]!.trend).toEqual([3, 1]);
  });
});
