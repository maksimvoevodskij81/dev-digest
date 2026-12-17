import { describe, it, expect } from 'vitest';
import type { AttributedFinding, MultiRunRun } from '@devdigest/shared/contracts/multi-agent.js';
import { groupFindings } from '../src/modules/multi-agent/grouping.js';

const run = (id: string, status: MultiRunRun['status'] = 'done', deleted = false): MultiRunRun => ({
  run_id: deleted ? null : id, run_deleted: deleted, agent_id: `ag-${id}`, agent_name: id, status,
  error: null, duration_ms: null, tokens_in: null, tokens_out: null, cost_usd: null,
  findings_count: null, grounding: null,
});
let n = 0;
const f = (runId: string, file: string, s: number, e: number, o: Record<string, unknown> = {}): AttributedFinding => ({
  attribution: { finding_id: `f${++n}`, review_id: 'rv', run_id: runId, agent_id: null, agent_name: null, source: 'local' },
  finding: {
    id: `f${n}`, severity: 'WARNING', category: 'bug', title: 'unrelated words here', file, start_line: s,
    end_line: e, rationale: '', confidence: 0.5, review_id: 'rv', accepted_at: null, dismissed_at: null, ...o,
  } as AttributedFinding['finding'],
});
const runs = [run('A'), run('B')];

describe('groupFindings', () => {
  it('groups overlapping same-file findings across agents', () => {
    const g = groupFindings([f('A', 'x.ts', 1, 5), f('B', 'x.ts', 4, 9)], runs);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ file: 'x.ts', start_line: 1, end_line: 9 });
    expect(g[0]!.verdicts.map((v) => v.verdict)).toEqual(['flagged', 'flagged']);
  });
  it('chain overlap is transitive', () => {
    const g = groupFindings([f('A', 'x.ts', 1, 3), f('B', 'x.ts', 3, 6), f('A', 'x.ts', 6, 8)], runs);
    expect(g).toHaveLength(1);
    expect(g[0]!.members).toHaveLength(3);
  });
  it('does not group different files or disjoint lines', () => {
    expect(groupFindings([f('A', 'x.ts', 1, 5), f('B', 'y.ts', 1, 5), f('B', 'x.ts', 6, 9)], runs)).toHaveLength(3);
  });
  it('same category OR title jaccard >= 0.3', () => {
    expect(groupFindings([f('A', 'x.ts', 1, 5), f('B', 'x.ts', 1, 5, { category: 'style', title: 'nothing shared' })], runs)).toHaveLength(2);
    const t = { title: 'SQL injection in query', category: 'security' };
    expect(
      groupFindings([f('A', 'x.ts', 1, 5, t), f('B', 'x.ts', 1, 5, { title: 'query injection risk', category: 'style' })], runs),
    ).toHaveLength(1);
  });
  it('same agent duplicates -> count 2', () => {
    const g = groupFindings([f('A', 'x.ts', 1, 5), f('A', 'x.ts', 2, 3)], runs);
    expect(g[0]!.verdicts[0]).toMatchObject({ verdict: 'flagged', count: 2 });
    expect(g[0]!.verdicts[1]).toMatchObject({ verdict: 'did_not_flag', count: 0 });
  });
  it('failed agent -> no_result, not did_not_flag', () => {
    const g = groupFindings([f('A', 'x.ts', 1, 5)], [run('A'), run('B', 'failed'), run('C', null, true)]);
    expect(g[0]!.verdicts.map((v) => v.verdict)).toEqual(['flagged', 'no_result', 'no_result']);
    expect(g[0]!.is_conflict).toBe(false);
  });
  it('conflict when one done agent did not flag', () => {
    expect(groupFindings([f('A', 'x.ts', 1, 5)], runs)[0]!.is_conflict).toBe(true);
  });
  it('conflict when max severities differ', () => {
    const g = groupFindings([f('A', 'x.ts', 1, 5, { severity: 'CRITICAL' }), f('B', 'x.ts', 1, 5)], runs);
    expect(g[0]!.is_conflict).toBe(true);
    expect(g[0]!.verdicts.map((v) => v.max_severity)).toEqual(['CRITICAL', 'WARNING']);
  });
  it('no conflict when all agree', () => {
    expect(groupFindings([f('A', 'x.ts', 1, 5), f('B', 'x.ts', 1, 5)], runs)[0]!.is_conflict).toBe(false);
  });
  it('non-finding kinds are not grouped', () => {
    expect(groupFindings([f('A', 'x.ts', 1, 5, { kind: 'secret_leak' }), f('B', 'x.ts', 1, 5, { kind: null })], runs)).toHaveLength(1);
  });
  it('deterministic: shuffled input -> identical output', () => {
    const items = Array.from({ length: 30 }, (_, i) => f(i % 2 ? 'A' : 'B', `f${i % 3}.ts`, i, i + 2, { title: `t${i % 4} alpha` }));
    const a = groupFindings([...items], runs);
    const b = groupFindings([...items].reverse().sort(() => 0.5 - ((n = (n * 7 + 3) % 11), n / 11)), runs);
    expect(b).toEqual(a);
  });
  it('members deep-equal the input findings', () => {
    const x = f('A', 'x.ts', 1, 5);
    const copy = structuredClone(x);
    const g = groupFindings([x], runs);
    expect(g[0]!.members[0]).toBe(x);
    expect(g[0]!.members[0]).toEqual(copy);
  });
  it('300 findings group in < 50 ms', () => {
    const items = Array.from({ length: 300 }, (_, i) => f(i % 2 ? 'A' : 'B', `f${i % 10}.ts`, i * 10, i * 10 + 3));
    const t = performance.now();
    groupFindings(items, runs);
    expect(performance.now() - t).toBeLessThan(50);
  });
});
