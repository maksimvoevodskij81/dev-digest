import { describe, it, expect } from 'vitest';
import type { AttributedFinding, MultiRunRun } from '@devdigest/shared/contracts/multi-agent.js';
import { groupFindings, groupPullFindings } from '../src/modules/multi-agent/grouping.js';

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
  it('same category and lines but a different problem -> two groups', () => {
    const auth = { title: 'Missing authorization check on the export route', rationale: 'Anyone can call the export route.' };
    const ssrf = { title: 'Server side request forgery in the webhook fetch', rationale: 'The url comes from the user.' };
    // category is no longer enough: the problems differ
    expect(groupFindings([f('A', 'x.ts', 1, 5, auth), f('B', 'x.ts', 1, 5, ssrf)], runs)).toHaveLength(2);
  });
  it('same problem in other words -> one group', () => {
    const a = { title: 'SQL injection in user query', category: 'security' };
    const b = { title: 'User query is open to injection', rationale: 'SQL text is built from user input', category: 'style' };
    // the words of both titles are found in the other finding
    expect(groupFindings([f('A', 'x.ts', 1, 5, a), f('B', 'x.ts', 1, 5, b)], runs)).toHaveLength(1);
  });
  it('agent title inside a long comment -> one group', () => {
    const agent = { title: 'Token logged in plain text' };
    const comment = {
      title: 'Please check this', source: 'copilot', category: 'external',
      rationale: 'Please check this. The token is logged in plain text here and anyone with log access can read it.',
    };
    // the agent title words all occur in the comment body
    expect(groupFindings([f('A', 'x.ts', 1, 5, agent), f('B', 'x.ts', 1, 5, comment)], runs)).toHaveLength(1);
  });
  it('only the comment words match the agent -> not joined', () => {
    const agent = { title: 'Retry loop without a limit in the worker', rationale: 'It spins forever.' };
    const comment = { title: 'Retry', source: 'copilot', category: 'external', rationale: 'Retry' };
    // the comment title is covered by the agent text, but the agent title is not covered by the comment
    expect(groupFindings([f('A', 'x.ts', 1, 5, agent), f('B', 'x.ts', 1, 5, comment)], runs)).toHaveLength(2);
  });
  it('two agents with a title that has no words -> not joined', () => {
    // a title of only short words has no tokens: share is 0
    expect(groupFindings([f('A', 'x.ts', 1, 5, { title: 'a b' }), f('B', 'x.ts', 1, 5, { title: 'a b' })], runs)).toHaveLength(2);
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
  it('300 overlapping findings with long text group in < 50 ms', () => {
    const words = Array.from({ length: 40 }, (_, k) => `word${k}`);
    const text = (i: number, n: number) => Array.from({ length: n }, (_, k) => words[(i * 7 + k * 3) % 40]).join(' ');
    // one file, all lines overlap, so every pair reaches the token code
    const items = Array.from({ length: 300 }, (_, i) =>
      f(i % 2 ? 'A' : 'B', 'x.ts', 1, 400, { title: text(i, 12), rationale: text(i + 5, 80) }),
    );
    const t = performance.now();
    groupFindings(items, runs);
    // the whole run stays inside the budget
    expect(performance.now() - t).toBeLessThan(50);
  });
});

describe('groupPullFindings', () => {
  const rep = (key: string, name: string, source = 'devdigest') => ({ key, source, name });
  const item = (r: ReturnType<typeof rep>, o: Record<string, unknown> = {}) => ({
    reporter: r, finding: f('A', 'x.ts', 1, 5, { title: 'Token logged in plain text', ...o }).finding,
  });
  it('two findings of one agent are not a group', () => {
    // one reporter alone gives no group
    expect(groupPullFindings([item(rep('a1', 'Sec')), item(rep('a1', 'Sec'))])).toEqual([]);
  });
  it('an agent and a Copilot comment on the same problem -> one group with both reporters', () => {
    const g = groupPullFindings([
      item(rep('a1', 'Sec')),
      item(rep('copilot:bot', 'bot', 'copilot'), { source: 'copilot', title: 'Check', rationale: 'The token is logged in plain text.' }),
    ]);
    // one group
    expect(g).toHaveLength(1);
    // both reporters are listed
    expect(g[0]!.reporters).toEqual([{ source: 'devdigest', name: 'Sec' }, { source: 'copilot', name: 'bot' }]);
    // both findings are members
    expect(g[0]!.finding_ids).toHaveLength(2);
  });
});
