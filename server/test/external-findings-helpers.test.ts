import { describe, it, expect } from 'vitest';
import type { PrReviewComment } from '@devdigest/shared';
import { DEFAULT_EXTERNAL_REVIEW_SOURCES } from '@devdigest/shared/contracts/external-findings.js';
import {
  classifyComment,
  toFindingFields,
  planImport,
  hashBody,
  isRateLimitError,
  resolveSources,
  selectPrsForPoll,
  tallySkips,
  type ExistingExternal,
  type ExternalFindingFields,
} from '../src/modules/external-findings/helpers.js';

const sources = DEFAULT_EXTERNAL_REVIEW_SOURCES;

const comment = (over: Partial<PrReviewComment> = {}): PrReviewComment => ({
  id: 1,
  path: 'src/a.ts',
  line: 10,
  original_line: 8,
  side: 'RIGHT',
  body: 'Fix this\nmore text',
  user: 'alice',
  created_at: '2026-12-01T00:00:00Z',
  html_url: 'https://github.com/o/r/pull/1#discussion_r1',
  in_reply_to_id: null,
  is_outdated: false,
  user_type: 'User',
  ...over,
});

describe('classifyComment', () => {
  it('skips a reply in a thread (AC-48)', () => {
    // A reply has in_reply_to_id set, so it never becomes a finding.
    expect(classifyComment(comment({ in_reply_to_id: 5 }), 'bob', sources)).toMatchObject({ kind: 'skip', reason: 'reply' });
  });

  it('skips the PR author, case-insensitive (AC-55a)', () => {
    expect(classifyComment(comment({ user: 'Alice' }), 'aLICE', sources)).toMatchObject({ kind: 'skip', reason: 'pr_author' });
  });

  it('does not skip a mapped bot that authored the PR (ruling AC-55a)', () => {
    // Copilot coding agent opens the PR; its own review comments are still classified by the map.
    const r = classifyComment(comment({ user: 'Copilot', user_type: 'Bot' }), { login: 'Copilot', user_type: 'Bot' }, sources);
    expect(r).toEqual({ kind: 'import', source: 'copilot', author: 'Copilot' });
  });

  it('maps Copilot to copilot', () => {
    expect(classifyComment(comment({ user: 'Copilot', user_type: 'Bot' }), 'bob', sources)).toMatchObject({ kind: 'import', source: 'copilot' });
  });

  it('maps aikido-pr-checks[bot] to aikido', () => {
    expect(classifyComment(comment({ user: 'aikido-pr-checks[bot]', user_type: 'Bot' }), 'bob', sources)).toMatchObject({ kind: 'import', source: 'aikido' });
  });

  it('maps a person to human', () => {
    expect(classifyComment(comment(), 'bob', sources)).toEqual({ kind: 'import', source: 'human', author: 'alice' });
  });

  it('skips an unknown bot', () => {
    expect(classifyComment(comment({ user: 'x[bot]', user_type: 'Bot' }), 'bob', sources)).toMatchObject({ kind: 'skip', reason: 'unknown_bot' });
  });

  it('skips a comment with a missing user_type that is not in the map', () => {
    expect(classifyComment(comment({ user: 'ghost', user_type: undefined }), 'bob', sources)).toMatchObject({ kind: 'skip', reason: 'unknown_bot' });
  });
});

describe('tallySkips', () => {
  it('counts unknown bots per author', () => {
    const skips = [
      { reason: 'unknown_bot' as const, author: 'a[bot]' },
      { reason: 'unknown_bot' as const, author: 'a[bot]' },
      { reason: 'unknown_bot' as const, author: 'b[bot]' },
      { reason: 'reply' as const, author: 'c' },
    ];
    expect(tallySkips(skips)).toEqual([
      { author: 'a[bot]', count: 2 },
      { author: 'b[bot]', count: 1 },
    ]);
  });
});

describe('toFindingFields', () => {
  it('cuts a 5000-char body to 4000 and sets body_cut (AC-49)', () => {
    const f = toFindingFields(comment({ body: 'x'.repeat(5000) }));
    expect(f.rationale).toHaveLength(4000);
    expect(f.bodyCut).toBe(true);
  });

  it('keeps a short body whole, no cut flag', () => {
    const f = toFindingFields(comment({ body: 'short' }));
    expect(f).toMatchObject({ rationale: 'short', bodyCut: false });
  });

  it('cuts a 300-char first line to 120 for the title', () => {
    expect(toFindingFields(comment({ body: 'y'.repeat(300) })).title).toHaveLength(120);
  });

  it('uses the first non-empty line as title', () => {
    expect(toFindingFields(comment({ body: '\n\n  Hello \nrest' })).title).toBe('Hello');
  });

  it('uses original_line when line is null', () => {
    expect(toFindingFields(comment({ line: null, original_line: 7 }))).toMatchObject({ startLine: 7, endLine: 7 });
  });

  it('uses 0 when both lines are null', () => {
    expect(toFindingFields(comment({ line: null, original_line: null }))).toMatchObject({ startLine: 0, endLine: 0 });
  });

  it('copies is_outdated to outdated (AC-54)', () => {
    expect(toFindingFields(comment({ is_outdated: true })).outdated).toBe(true);
  });
});

const stored = (f: ExternalFindingFields, over: Partial<ExistingExternal> = {}): ExistingExternal => ({
  id: `f${f.externalId}`,
  externalId: f.externalId,
  title: f.title,
  rationale: f.rationale,
  file: f.file,
  startLine: f.startLine,
  endLine: f.endLine,
  htmlUrl: f.htmlUrl,
  edited: false,
  outdated: f.outdated,
  deletedOnGithub: false,
  bodyCut: f.bodyCut,
  bodyHash: f.bodyHash,
  ...over,
});

describe('planImport', () => {
  const a = toFindingFields(comment({ id: 1 }));
  const b = toFindingFields(comment({ id: 2, body: 'other' }));

  it('inserts new comments', () => {
    expect(planImport([], [a, b], true).counts).toEqual({ imported: 2, updated: 0, unchanged: 0, flagged_deleted: 0 });
  });

  it('an unchanged re-plan imports and updates nothing (NF-11)', () => {
    const plan = planImport([stored(a), stored(b)], [a, b], true);
    expect(plan.counts).toEqual({ imported: 0, updated: 0, unchanged: 2, flagged_deleted: 0 });
  });

  it('a body change updates the text and marks edited, never touching decisions (AC-51)', () => {
    const plan = planImport([stored(a)], [{ ...a, rationale: 'new body', title: 'new body', bodyHash: hashBody('new body') }], true);
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].patch).toMatchObject({ rationale: 'new body', edited: true });
    expect(Object.keys(plan.updates[0].patch)).not.toContain('acceptedAt');
  });

  it('edited stays true when only another field changes (sticky)', () => {
    const plan = planImport([stored(a, { edited: true })], [{ ...a, outdated: true }], true);
    expect(plan.updates[0].patch).toEqual({ outdated: true });
  });

  it('flags an outdated comment without dismissing it (AC-54)', () => {
    const plan = planImport([stored(a)], [{ ...a, outdated: true }], true);
    expect(plan.updates[0].patch).toEqual({ outdated: true });
  });

  it('an absent comment on a full fetch gets the deleted flag (AC-52)', () => {
    const plan = planImport([stored(a), stored(b)], [a], true);
    expect(plan.flagDeleted).toEqual(['f2']);
    expect(plan.counts.flagged_deleted).toBe(1);
  });

  it('an absent comment on a truncated fetch gets no flag', () => {
    expect(planImport([stored(a), stored(b)], [a], false).flagDeleted).toEqual([]);
  });

  it('a patch with only the hash backfill is written but counted as unchanged', () => {
    const plan = planImport([stored(a, { bodyHash: null })], [a], true);
    // expected: one write (the hash), but nothing the owner would see as changed
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].patch).toEqual({ bodyHash: a.bodyHash });
    expect(plan.counts).toMatchObject({ updated: 0, unchanged: 1 });
  });

  it('an already flagged absent comment is not flagged again', () => {
    expect(planImport([stored(a, { deletedOnGithub: true })], [], true).flagDeleted).toEqual([]);
  });

  it('clears the deleted flag when the comment is back', () => {
    const plan = planImport([stored(a, { deletedOnGithub: true })], [a], true);
    expect(plan.updates[0].patch).toEqual({ deletedOnGithub: false });
  });

  it('no comments and nothing stored gives zero counts (AC-65)', () => {
    expect(planImport([], [], true).counts).toEqual({ imported: 0, updated: 0, unchanged: 0, flagged_deleted: 0 });
  });
});

describe('selectPrsForPoll', () => {
  const now = new Date('2026-12-20T00:00:00Z');

  it('takes open PRs and closed PRs updated after the last import, skips closed unchanged (AC-46a)', () => {
    const prs = [
      { id: 'open', status: 'open', updated_at: '2026-12-01T00:00:00Z' },
      { id: 'closedSame', status: 'closed', updated_at: '2026-12-01T00:00:00Z' },
      { id: 'closedNew', status: 'merged', updated_at: '2026-12-15T00:00:00Z' },
    ];
    const states = new Map([
      ['open', { last_attempt_at: '2026-12-10T00:00:00Z', last_success_at: '2026-12-10T00:00:00Z' }],
      ['closedSame', { last_attempt_at: '2026-12-10T00:00:00Z', last_success_at: '2026-12-10T00:00:00Z' }],
      ['closedNew', { last_attempt_at: '2026-12-10T00:00:00Z', last_success_at: '2026-12-10T00:00:00Z' }],
    ]);
    expect(selectPrsForPoll(prs, states, now, 50).map((p) => p.id).sort()).toEqual(['closedNew', 'open']);
  });

  it('takes a closed PR that was never imported', () => {
    expect(selectPrsForPoll([{ id: 'c', status: 'closed', updated_at: null }], new Map(), now, 50)).toHaveLength(1);
  });

  it('skips a PR claimed less than 2 minutes ago without a success since; takes it again later (double polls)', () => {
    const prs = [
      { id: 'claimed', status: 'open', updated_at: null },
      { id: 'old', status: 'open', updated_at: null },
      { id: 'done', status: 'open', updated_at: null },
    ];
    const states = new Map([
      ['claimed', { last_attempt_at: '2026-12-19T23:59:00Z', last_success_at: '2026-12-10T00:00:00Z' }],
      ['old', { last_attempt_at: '2026-12-19T23:50:00Z', last_success_at: null }],
      ['done', { last_attempt_at: '2026-12-19T23:59:00Z', last_success_at: '2026-12-19T23:59:30Z' }],
    ]);
    // expected: only the fresh claim is skipped; an old attempt and a finished import are picked
    expect(selectPrsForPoll(prs, states, now, 50).map((p) => p.id).sort()).toEqual(['done', 'old']);
  });

  it('caps at 50 of 60 PRs, never-imported first then oldest import', () => {
    const prs = Array.from({ length: 60 }, (_, i) => ({ id: `p${i}`, status: 'open', updated_at: null }));
    const states = new Map(
      prs.slice(0, 55).map((p, i) => [p.id, { last_attempt_at: new Date(Date.UTC(2026, 11, 1, 0, 0, 55 - i)).toISOString(), last_success_at: null }]),
    );
    const picked = selectPrsForPoll(prs, states, now, 50).map((p) => p.id);
    expect(picked).toHaveLength(50);
    // p55..p59 never imported come first; p54 has the oldest attempt among the rest.
    expect(picked.slice(0, 5)).toEqual(['p55', 'p56', 'p57', 'p58', 'p59']);
    expect(picked[5]).toBe('p54');
    expect(picked).not.toContain('p0');
  });
});

describe('resolveSources', () => {
  it('uses the default map only when nothing valid is stored', () => {
    // Expected: null -> defaults; a stored map wins.
    expect(resolveSources(null)).toBe(DEFAULT_EXTERNAL_REVIEW_SOURCES);
    const own = [{ login: 'x-bot', source: 'xbot' }];
    expect(resolveSources(own)).toBe(own);
  });
});

describe('planImport: full-body edits and skipped comments', () => {
  const long = (tail: string) => `title\n${'x'.repeat(4500)}${tail}`;

  it('detects an edit after the 4000-char cut (hash of the full body)', () => {
    const before = toFindingFields(comment({ id: 9, body: long('A') }));
    const after = toFindingFields(comment({ id: 9, body: long('B') }));
    // expected: stored rationale is identical (cut), yet the hash differs -> edited
    expect(after.rationale).toBe(before.rationale);
    const plan = planImport([stored(before)], [after], true);
    expect(plan.updates[0]!.patch).toMatchObject({ edited: true, bodyHash: hashBody(long('B')) });
  });

  it('an unchanged long body is unchanged', () => {
    const f = toFindingFields(comment({ id: 9, body: long('A') }));
    expect(planImport([stored(f)], [f], true).counts.unchanged).toBe(1);
  });

  it('a row without a stored hash is backfilled silently, not marked edited', () => {
    const f = toFindingFields(comment({ id: 9 }));
    const plan = planImport([stored(f, { bodyHash: null })], [f], true);
    expect(plan.updates[0]!.patch).toEqual({ bodyHash: f.bodyHash });
  });

  it('a comment fetched but skipped is not flagged deleted', () => {
    const f = toFindingFields(comment({ id: 1 }));
    // expected: id 1 is in the fetched ids although not in incoming
    expect(planImport([stored(f)], [], true, [1]).flagDeleted).toEqual([]);
    expect(planImport([stored(f)], [], true, []).flagDeleted).toEqual(['f1']);
  });
});

describe('isRateLimitError', () => {
  it('matches 429, and 403 with exhausted quota or rate-limit text only', () => {
    expect(isRateLimitError({ status: 429 })).toBe(true);
    expect(isRateLimitError({ status: 403, response: { headers: { 'x-ratelimit-remaining': '0' } } })).toBe(true);
    expect(isRateLimitError({ status: 403, message: 'API rate limit exceeded' })).toBe(true);
    expect(isRateLimitError({ status: 403, message: 'Resource not accessible' })).toBe(false);
    expect(isRateLimitError(new Error('boom'))).toBe(false);
  });
});
