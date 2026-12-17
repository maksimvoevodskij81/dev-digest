import { describe, it, expect } from 'vitest';
import {
  deriveMultiRunStatus, estimateRun, toAttribution, toMultiRunRuns, toRunStatus,
} from '../src/modules/multi-agent/helpers.js';

const row = (o: object = {}) => ({
  id: 'r1', agentId: 'a1', status: 'done', startedAt: new Date(0), error: null, durationMs: 1,
  tokensIn: 2, tokensOut: 3, costUsd: 0.1, findingsCount: 4, grounding: '5/5 passed', ...o,
});
const sample = (agent_id: string, duration_ms: number | null, cost_usd: number | null, status = 'done') => ({
  agent_id, status, duration_ms, cost_usd,
});

describe('status', () => {
  it('queued/running/done/failed derivation', () => {
    // running without started_at = still in the queue
    expect(toRunStatus({ status: 'running', startedAt: null })).toBe('queued');
    expect(toRunStatus({ status: 'running', startedAt: new Date() })).toBe('running');
    expect(toRunStatus({ status: 'done', startedAt: null })).toBe('done');
    const s = (...x: any[]) => deriveMultiRunStatus(x.map((status) => ({ status })));
    expect(s('done', 'queued')).toBe('running');
    expect(s('done', 'failed')).toBe('done');
    expect(s('failed', 'cancelled')).toBe('failed');
    // zero remaining runs counts as failed
    expect(s()).toBe('failed');
    expect(s(null, null)).toBe('failed');
  });
});

describe('toMultiRunRuns / toAttribution', () => {
  it('one entry per agent id, missing run -> run_deleted', () => {
    const out = toMultiRunRuns(['a1', 'a2'], [row()], { a1: 'Sec', a2: 'Style' });
    expect(out.map((r) => r.run_deleted)).toEqual([false, true]);
    expect(out[0]).toMatchObject({ run_id: 'r1', status: 'done', grounding: '5/5 passed', agent_name: 'Sec' });
    expect(out[1]).toMatchObject({ run_id: null, status: null, agent_id: 'a2', agent_name: 'Style' });
  });
  it('deleted agent keeps its run; only a really deleted run is run_deleted (AC-40, AC-24)', () => {
    // a2 was deleted (FK set null on its run), a3 exists but its run was deleted
    const out = toMultiRunRuns(['a1', 'a2', 'a3'], [row(), row({ id: 'r2', agentId: null })], { a1: 'Sec', a3: 'Style' });
    expect(out[1]).toMatchObject({ run_id: 'r2', run_deleted: false, agent_id: null, agent_name: null, status: 'done' });
    expect(out[2]).toMatchObject({ run_id: null, run_deleted: true, agent_id: 'a3', agent_name: 'Style' });
  });
  it('null agent -> null agent_id and name (AC-40)', () => {
    expect(toAttribution('f', 'rv', { id: 'r', agentId: null, source: 'local' }, 'Gone')).toEqual({
      finding_id: 'f', review_id: 'rv', run_id: 'r', agent_id: null, agent_name: null, source: 'local',
    });
  });
});

describe('estimateRun', () => {
  it('no history -> partial, excluded', () => {
    const e = estimateRun(['a1', 'a2'], [sample('a1', 100, 1), sample('a1', 300, 3)], 3);
    expect(e.agents[1]).toMatchObject({ sample_size: 0, mean_duration_ms: null, mean_cost_usd: null });
    expect(e.agents[0]).toMatchObject({ sample_size: 2, mean_duration_ms: 200, mean_cost_usd: 2 });
    expect(e.total).toEqual({ agents: 1, duration_ms: 200, cost_usd: 2, partial: true });
  });
  it('null cost -> unknown, partial', () => {
    const e = estimateRun(['a1'], [sample('a1', 100, null), sample('a1', 100, 1)], 3);
    expect(e.agents[0]).toMatchObject({ mean_cost_usd: null, cost_partial: true });
    expect(e.total).toMatchObject({ cost_usd: null, partial: true });
  });
  it('ignores non-done samples and uses at most 10', () => {
    const many = Array.from({ length: 12 }, (_, i) => sample('a1', i < 10 ? 10 : 1000, 1));
    expect(estimateRun(['a1'], [sample('a1', 9999, 9, 'failed'), ...many], 3).agents[0]!.mean_duration_ms).toBe(10);
  });
  it('5 agents, limit 3 -> wave max sum', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const durs = [10, 50, 20, 5, 7];
    const e = estimateRun(ids, ids.map((id, i) => sample(id, durs[i]!, 1)), 3);
    // waves: [10,50,20] -> 50, [5,7] -> 7
    expect(e.total.duration_ms).toBe(57);
    expect(e.total.cost_usd).toBe(5);
    expect(e.total.partial).toBe(false);
  });
});
