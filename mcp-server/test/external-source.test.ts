import { describe, expect, it } from 'vitest';
import { compactReview, isDevdigestReview, latestPerAgent } from '../src/format.js';
import type { Review } from '../src/types.js';

const review = (over: Partial<Review>): Review => ({
  id: 'rv', agent_id: 'a1', agent_name: 'Security Reviewer', run_id: 'run1', verdict: 'request_changes',
  summary: 's', score: 60, created_at: '2026-12-01T10:00:00Z', findings: [], ...over,
});

describe('external reviews stay out of the gate verdict', () => {
  const agent = review({});
  const copilot = review({
    id: 'ext', agent_id: null as unknown as string, agent_name: 'copilot', run_id: null,
    source: 'copilot', created_at: '2026-12-02T10:00:00Z',
  });

  it('latestPerAgent returns only the agent review', () => {
    // the copilot review is newer but has no agent: it must be dropped
    expect(latestPerAgent([agent, copilot]).map((r) => r.id)).toEqual(['rv']);
  });

  it('keeps reviews with source devdigest or no source', () => {
    // old API responses have no source field
    expect(isDevdigestReview(review({ source: 'devdigest' }))).toBe(true);
    expect(isDevdigestReview(review({}))).toBe(true);
    expect(isDevdigestReview(copilot)).toBe(false);
  });

  it('compactReview counts of the agent review are unchanged', () => {
    // compactReview does not read source
    expect(compactReview(agent).counts).toEqual({ CRITICAL: 0, WARNING: 0, SUGGESTION: 0 });
  });
});
