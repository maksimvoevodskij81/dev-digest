import { describe, it, expect } from 'vitest';
import { findingRowToDto, reviewToDto } from '../src/modules/reviews/helpers.js';
import { selectLatestReviews } from '../src/modules/smart-diff/helpers.js';

// Fixed clock: no Date.now() anywhere in these tests.
const T0 = new Date('2026-12-20T10:00:00.000Z');

function findingRow(over: Record<string, unknown> = {}) {
  return {
    id: 'f1',
    reviewId: 'r1',
    file: 'src/a.ts',
    startLine: 3,
    endLine: 4,
    severity: 'WARNING',
    category: 'bug',
    title: 't',
    rationale: 'r',
    suggestion: null,
    confidence: 0.9,
    kind: 'finding',
    trifectaComponents: null,
    acceptedAt: null,
    dismissedAt: null,
    source: 'devdigest',
    externalId: null,
    htmlUrl: null,
    author: null,
    edited: false,
    outdated: false,
    deletedOnGithub: false,
    bodyCut: false,
    ...over,
  } as never;
}

function reviewRow(over: Record<string, unknown> = {}) {
  return {
    id: 'r1',
    workspaceId: 'w',
    prId: 'p',
    agentId: null,
    runId: null,
    kind: 'review',
    verdict: null,
    summary: null,
    score: null,
    model: null,
    source: 'devdigest',
    createdAt: T0,
    ...over,
  } as never;
}

describe('findingRowToDto external fields', () => {
  it('agent row -> source devdigest, no link data, all flags false', () => {
    const dto = findingRowToDto(findingRow());
    // Agent findings keep the old shape plus neutral external fields.
    expect(dto.source).toBe('devdigest');
    expect(dto.external_id).toBeNull();
    expect(dto.html_url).toBeNull();
    expect(dto.author).toBeNull();
    expect(dto.flags).toEqual({ edited: false, outdated: false, deleted_on_github: false, body_cut: false });
  });

  it('external row -> its own fields and flags', () => {
    const dto = findingRowToDto(
      findingRow({
        source: 'copilot',
        externalId: 4242,
        htmlUrl: 'https://github.com/a/b/pull/1#discussion_r4242',
        author: 'Copilot',
        edited: true,
        deletedOnGithub: true,
      }),
    );
    // The row values pass through unchanged.
    expect(dto).toMatchObject({
      source: 'copilot',
      external_id: 4242,
      html_url: 'https://github.com/a/b/pull/1#discussion_r4242',
      author: 'Copilot',
      flags: { edited: true, outdated: false, deleted_on_github: true, body_cut: false },
    });
  });
});

describe('reviewToDto source', () => {
  it('carries the review source', () => {
    // An external review reports its label; an agent review reports devdigest.
    expect(reviewToDto(reviewRow({ source: 'aikido' }), []).source).toBe('aikido');
    expect(reviewToDto(reviewRow(), []).source).toBe('devdigest');
  });
});

describe('selectLatestReviews', () => {
  it('ignores an external review, even when it is the newest', () => {
    const agent = { review: reviewRow({ id: 'a', agentId: 'ag1' }), findings: [] };
    const external = {
      review: reviewRow({ id: 'e', source: 'copilot', createdAt: new Date('2026-12-21T00:00:00.000Z') }),
      findings: [],
    };
    // Only the agent review is kept; the external one does not take the null-agent bucket either.
    expect(selectLatestReviews([agent, external]).map((r) => r.review.id)).toEqual(['a']);
  });
});
