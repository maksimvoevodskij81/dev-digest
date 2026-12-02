import { describe, it, expect, vi } from 'vitest';
import { MockGitClient, MockGitHubClient, MockWebFetchClient } from '../src/adapters/mocks.js';
import { resolveReferences, type IntentLog } from '../src/modules/intent/references.js';
import { REFERENCE_BUDGET_CHARS } from '../src/modules/intent/constants.js';

const repo = { owner: 'acme', name: 'app' };

function makeLog(): IntentLog & { info: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn> } {
  return { info: vi.fn(), warn: vi.fn() };
}

describe('resolveReferences', () => {
  it('resolves repo file, issue and url through the ports', async () => {
    const out = await resolveReferences(
      [
        { kind: 'repo-file', path: 'docs/plan.md' },
        { kind: 'github', owner: 'acme', name: 'app', number: 7 },
        { kind: 'url', url: 'https://example.com/a' },
      ],
      {
        repo,
        git: new MockGitClient({ files: { 'docs/plan.md': 'the plan' } }),
        github: new MockGitHubClient(),
        webFetch: new MockWebFetchClient({ pages: { 'https://example.com/a': 'page text' } }),
      },
    );
    // Behaviour: each kind yields a reference with its source and content.
    expect(out.truncated).toBe(false);
    expect(out.refs.map((r) => [r.kind, r.source])).toEqual([
      ['repo-file', 'docs/plan.md'],
      ['github', 'acme/app#7'],
      ['url', 'https://example.com/a'],
    ]);
    expect(out.refs[0]!.content).toBe('the plan');
    expect(out.refs[1]!.content).toContain('Issue #7');
    expect(out.refs[2]!.content).toBe('page text');
  });

  it('skips a failing ref (warn) and returns the others', async () => {
    const log = makeLog();
    const web = new MockWebFetchClient({
      pages: { 'https://ok.example/': 'fine' },
      fail: new Set(['https://bad.example/']),
    });
    const out = await resolveReferences(
      [
        { kind: 'url', url: 'https://bad.example/' },
        { kind: 'url', url: 'https://ok.example/' },
      ],
      { repo, git: new MockGitClient(), github: null, webFetch: web, log },
    );
    // Behaviour: one failure does not lose the other reference.
    expect(out.refs.map((r) => r.source)).toEqual(['https://ok.example/']);
    // Behaviour: the skip is logged once as a warning.
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it('skips unsafe and missing repo files without reading outside the repo', async () => {
    const git = new MockGitClient({ files: { '../secret.md': 'leak' } });
    const spy = vi.spyOn(git, 'readFile');
    const out = await resolveReferences(
      [
        { kind: 'repo-file', path: '../secret.md' },
        { kind: 'repo-file', path: 'docs/missing.md' },
      ],
      { repo, git, github: null, webFetch: null },
    );
    // Behaviour: traversal path is never read; empty (not found) is skipped.
    expect(out.refs).toEqual([]);
    expect(spy).not.toHaveBeenCalledWith(repo, '../secret.md');
  });

  it('falls back to the pull request when the issue lookup fails', async () => {
    class PrOnly extends MockGitHubClient {
      override async getIssue(): Promise<never> {
        throw new Error('not an issue');
      }
    }
    const out = await resolveReferences([{ kind: 'github', owner: 'acme', name: 'app', number: 3 }], {
      repo,
      git: new MockGitClient(),
      github: new PrOnly(),
      webFetch: null,
    });
    // Behaviour: a #N that is a PR still resolves (title from the PR).
    expect(out.refs).toHaveLength(1);
    expect(out.refs[0]!.kind).toBe('github');
    expect(out.refs[0]!.content.length).toBeGreaterThan(0);
  });

  it('skips github and url refs without throwing when clients are null', async () => {
    const log = makeLog();
    const out = await resolveReferences(
      [
        { kind: 'github', owner: 'acme', name: 'app', number: 1 },
        { kind: 'url', url: 'https://example.com/' },
      ],
      { repo, git: new MockGitClient(), github: null, webFetch: null, log },
    );
    // Behaviour: missing token / disabled fetch degrades to no refs.
    expect(out).toEqual({ refs: [], truncated: false });
    expect(log.info).toHaveBeenCalledTimes(1);
  });

  it('never logs the query string of a skipped url', async () => {
    const log = makeLog();
    await resolveReferences(
      [{ kind: 'url', url: 'https://example.com/spec?token=secret#x' }],
      { repo, git: new MockGitClient(), github: null, webFetch: null, log },
    );
    // Behaviour: a token in the query must not reach logs; origin + path is enough to debug.
    expect(log.info.mock.calls[0]![0]).toEqual({ url: 'https://example.com/spec' });
    expect(JSON.stringify(log.info.mock.calls)).not.toContain('secret');
  });

  it('logs truncation exactly once when the budget is exceeded', async () => {
    const log = makeLog();
    const big = 'y'.repeat(REFERENCE_BUDGET_CHARS);
    const out = await resolveReferences(
      [
        { kind: 'repo-file', path: 'a.md' },
        { kind: 'repo-file', path: 'b.md' },
      ],
      {
        repo,
        git: new MockGitClient({ files: { 'a.md': big, 'b.md': 'more' } }),
        github: null,
        webFetch: null,
        log,
      },
    );
    // Behaviour: over-budget input is flagged, trimmed and logged once.
    expect(out.truncated).toBe(true);
    expect(out.refs).toHaveLength(1);
    expect(log.info).toHaveBeenCalledTimes(1);
    expect(log.info.mock.calls[0]![0]).toMatchObject({ budget: REFERENCE_BUDGET_CHARS, droppedCount: 1 });
  });
});
