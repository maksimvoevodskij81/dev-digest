import { describe, it, expect } from 'vitest';
import { parse } from 'yaml';
import { renderWorkflow } from '../src/modules/ci/workflow.js';
import { ACTION_PINS } from '../src/modules/ci/constants.js';

const base = {
  slug: 'security-reviewer',
  agentName: 'Security Reviewer',
  triggers: ['opened', 'synchronize'] as ('opened' | 'synchronize' | 'reopened')[],
  postAs: 'github_review' as const,
};
const render = (o: Partial<Parameters<typeof renderWorkflow>[0]> = {}) => renderWorkflow({ ...base, ...o });
const doc = (o?: Parameters<typeof render>[0]) => parse(render(o));

describe('renderWorkflow', () => {
  it('is valid YAML with the expected shape', () => {
    // expected: pull_request trigger with the Configure types, ubuntu job with a 10 minute timeout
    const d = doc();
    expect(d.on.pull_request.types).toEqual(['opened', 'synchronize']);
    const job = d.jobs['devdigest-review-security-reviewer'];
    expect(job['runs-on']).toBe('ubuntu-latest');
    expect(job['timeout-minutes']).toBeLessThanOrEqual(15);
    expect(job.if).toContain('head.repo.full_name == github.repository');
    expect(d.concurrency['cancel-in-progress']).toBe(true);
  });

  it('uses pull_request, never pull_request_target, and checks out the base sha without credentials', () => {
    // expected: no pull_request_target; checkout of base.sha with persist-credentials false
    const text = render();
    expect(text).toContain('pull_request:');
    expect(text).not.toContain('pull_request_target');
    const co = doc().jobs['devdigest-review-security-reviewer'].steps[0];
    expect(co.with.ref).toBe('${{ github.event.pull_request.base.sha }}');
    expect(co.with['persist-credentials']).toBe(false);
  });

  it('sets permissions exactly, and only contents: read for post mode none', () => {
    // expected: AC-29
    expect(doc().permissions).toEqual({ contents: 'read', 'pull-requests': 'write' });
    expect(doc({ postAs: 'none' }).permissions).toEqual({ contents: 'read' });
  });

  it('pins every action to 40 hex plus a version comment', () => {
    // expected: AC-32
    const uses = render().split('\n').filter((l) => /^\s*- uses:/.test(l));
    expect(uses).toHaveLength(3);
    for (const l of uses) expect(l).toMatch(/@[0-9a-f]{40} # v\d/);
    expect(render()).toContain(`actions/checkout@${ACTION_PINS.checkout.sha} # ${ACTION_PINS.checkout.version}`);
  });

  it('has no github.event expression inside run lines', () => {
    // expected: AC-33
    for (const l of render().split('\n').filter((l) => /^\s*run:/.test(l))) {
      expect(l).not.toContain('${{');
    }
    expect(render()).toContain('run: node .devdigest/runner/index.js');
  });

  it('references only the two allowed secrets', () => {
    // expected: AC-31
    const refs = [...render().matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]);
    expect(new Set(refs)).toEqual(new Set(['OPENROUTER_API_KEY', 'GITHUB_TOKEN']));
  });

  it('sets the runner env, including post mode and the agent slug', () => {
    // expected: DEVDIGEST_POST_AS and DEVDIGEST_AGENT (EC-15) plus PR data
    const env = doc({ postAs: 'pr_comment' }).jobs['devdigest-review-security-reviewer'].steps[2].env;
    expect(env.DEVDIGEST_POST_AS).toBe('pr_comment');
    expect(env.DEVDIGEST_AGENT).toBe('security-reviewer');
    expect(Object.keys(env)).toEqual(
      expect.arrayContaining(['OPENROUTER_API_KEY', 'GITHUB_TOKEN', 'PR_NUMBER', 'PR_HEAD_SHA', 'DEVDIGEST_RUN_URL']),
    );
  });

  it('mentions review-action@v1 only in a comment', () => {
    // expected: AC-22
    const lines = render().split('\n').filter((l) => l.includes('review-action@v1'));
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l.trim().startsWith('#')).toBe(true);
  });

  it('survives a hostile agent name', () => {
    // expected: the name stays one string; no `${{`, no extra keys, no injected expression
    const evil = 'x"\nname: pwned\n# c ${{ secrets.X }} {{ y }}\'';
    const text = render({ agentName: evil });
    const d = parse(text);
    expect(typeof d.name).toBe('string');
    expect(d.name).toContain('x"');
    expect(d.name).not.toContain('${{');
    expect(Object.keys(d)).toEqual(['name', 'on', 'permissions', 'concurrency', 'jobs']);
    expect(text).not.toMatch(/\$\{\{\s*secrets\.X/);
    // workflow name, run step name, artifact name: nothing injected
    expect(text.match(/^\s*(- )?name:/gm)).toHaveLength(3);
  });

  it('rejects an unsafe slug or trigger', () => {
    // expected: nothing unvalidated reaches the YAML
    expect(() => render({ slug: 'a\nb: c' })).not.toThrow(); // slugified to a-b-c
    expect(render({ slug: 'a\nb: c' })).not.toContain('b: c');
    expect(() => render({ slug: '///' })).toThrow();
    expect(() => render({ triggers: ['x'] as never })).toThrow();
  });
});
