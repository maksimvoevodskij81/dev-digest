import { describe, expect, it } from 'vitest';
import { ToolError } from '../src/api.js';
import { compactReview, latestPerAgent } from '../src/format.js';
import { pickAgent, pickPull, pickRepo } from '../src/resolve.js';
import type { Agent, Finding, Review } from '../src/types.js';

const finding = (over: Partial<Finding>): Finding => ({
  severity: 'WARNING', category: 'bug', title: 't', file: 'a.ts', start_line: 1, end_line: 1,
  rationale: 'r', confidence: 0.5, ...over,
});
const review = (over: Partial<Review>): Review => ({
  id: 'rv', agent_id: 'a1', agent_name: 'Security Reviewer', run_id: 'run1', verdict: 'request_changes',
  summary: 's', score: 60, created_at: '2026-12-01T10:00:00Z', findings: [], ...over,
});

describe('compactReview', () => {
  it('drops dismissed findings, counts by severity and puts CRITICAL first', () => {
    const v = compactReview(review({
      findings: [
        finding({ severity: 'SUGGESTION', title: 'nit' }),
        finding({ severity: 'CRITICAL', title: 'ssrf', file: 'x.ts', start_line: 4, end_line: 9 }),
        finding({ severity: 'WARNING', title: 'gone', dismissed_at: '2026-12-01' }),
      ],
    }));
    expect(v.counts).toEqual({ CRITICAL: 1, WARNING: 0, SUGGESTION: 1 });
    expect(v.findings.map((f) => f.title)).toEqual(['ssrf', 'nit']);
    expect(v.findings[0]!.location).toBe('x.ts:4-9');
  });

  it('clips long text so the answer stays small', () => {
    const v = compactReview(review({ findings: [finding({ rationale: 'x'.repeat(1000) })] }));
    expect(v.findings[0]!.why!.length).toBeLessThanOrEqual(301);
  });
});

describe('latestPerAgent', () => {
  it('keeps only the newest review of each agent', () => {
    const out = latestPerAgent([
      review({ id: 'old', created_at: '2026-12-01T10:00:00Z' }),
      review({ id: 'new', created_at: '2026-12-02T10:00:00Z' }),
      review({ id: 'other', agent_id: 'a2', agent_name: 'General Reviewer' }),
    ]);
    expect(out.map((r) => r.id).sort()).toEqual(['new', 'other']);
  });
});

describe('resolvers name the valid values on a miss', () => {
  const repos = [
    { id: 'r1', full_name: 'me/dev-digest', name: 'dev-digest' },
    { id: 'r2', full_name: 'acme/payments-api', name: 'payments-api' },
  ];
  it('finds a repo by full name or unique short name', () => {
    expect(pickRepo(repos, 'ME/dev-digest').id).toBe('r1');
    expect(pickRepo(repos, 'payments-api').id).toBe('r2');
  });
  it('unknown repo lists the known ones', () => {
    expect(() => pickRepo(repos, 'nope')).toThrow(/me\/dev-digest, acme\/payments-api/);
  });
  it('unknown PR lists the known numbers', () => {
    expect(() => pickPull([{ id: 'p', number: 3, title: '' }], 7, 'me/dev-digest')).toThrow(/#3/);
  });
  it('agent match is case-insensitive; a miss points to list_agents', () => {
    const agents = [{ id: 'a1', name: 'Security Reviewer' }] as Agent[];
    expect(pickAgent(agents, 'security reviewer').id).toBe('a1');
    expect(() => pickAgent(agents, 'Bob')).toThrow(ToolError);
    expect(() => pickAgent(agents, 'Bob')).toThrow(/list_agents/);
  });
});
