import { describe, it, expect } from 'vitest';
import { PERSONAL_MODEL_DEFAULTS, WORK_MODEL_DEFAULTS, type PersonalModels, type WorkModels } from '@devdigest/shared';
import { WorkProfileService } from '../src/modules/work-profile/service.js';
import type { RepoSubject } from '../src/modules/work-profile/helpers.js';

function fake(state: { owners: string[]; models?: WorkModels; personalModels?: PersonalModels; repos?: RepoSubject[] }) {
  const calls = { forkInfo: 0 };
  const repo = {
    workOwnersAllWorkspaces: async () => state.owners.map((o) => o.toLowerCase()),
    workSettings: async () => ({
      owners: state.owners,
      models: state.models ?? WORK_MODEL_DEFAULTS,
      personalModels: state.personalModels ?? PERSONAL_MODEL_DEFAULTS,
    }),
    forkInfo: async (_ws: string, names: string[]) => {
      calls.forkInfo++;
      // like the DB query: case-insensitive on fullName
      const lower = names.map((n) => n.toLowerCase());
      return (state.repos ?? []).filter((r) => lower.includes(r.fullName.toLowerCase()));
    },
  };
  return { svc: new WorkProfileService(undefined as never, repo), calls };
}

const cfg = { provider: 'openrouter' as const, model: 'deepseek/x' };
const ctx = (repos: RepoSubject[], tier: 'review' | 'cheap' = 'review') => ({
  workspaceId: 'w',
  repos,
  model: 'deepseek/x',
  tier,
});

describe('WorkProfileService', () => {
  it('empty owners: configured model unchanged, no DB lookup (AC-4)', async () => {
    const { svc, calls } = fake({ owners: [] });
    const r = await svc.resolveRoute(cfg, ctx([{ owner: 'SkillsTown', fullName: 'SkillsTown/a' }]));
    expect(r).toMatchObject({ profile: 'personal', provider: 'openrouter', model: 'deepseek/x', remappedFrom: null });
    expect(calls.forkInfo).toBe(0);
  });

  it('owner match remaps openrouter to the review default', async () => {
    const { svc } = fake({ owners: ['SkillsTown'] });
    const r = await svc.resolveRoute(cfg, ctx([{ owner: ' skillstown', fullName: 'skillstown/a' }]));
    expect(r).toMatchObject({ profile: 'work', provider: 'anthropic', model: 'claude-sonnet-5-5' });
    expect(r.remappedFrom).toEqual({ provider: 'openrouter', model: 'deepseek/x' });
  });

  it('anthropic agent keeps its model in work context', async () => {
    const { svc } = fake({ owners: ['acme'] });
    const r = await svc.resolveRoute({ provider: 'anthropic', model: 'claude-opus-5-5' }, ctx([{ owner: 'acme', fullName: 'acme/a' }]));
    expect(r).toMatchObject({ provider: 'anthropic', model: 'claude-opus-5-5', remappedFrom: null });
  });

  it('cheap tier uses the cheap default; custom work_models respected', async () => {
    const { svc } = fake({ owners: ['acme'], models: { review: 'r1', cheap: 'c1' } });
    const subj = [{ owner: 'acme', fullName: 'acme/a' }];
    expect((await svc.resolveRoute(cfg, ctx(subj, 'cheap'))).model).toBe('c1');
    expect((await svc.resolveRoute(cfg, ctx(subj, 'review'))).model).toBe('r1');
  });

  it('fork info is read from the repo row when missing (fork parent match)', async () => {
    const { svc, calls } = fake({
      owners: ['acme'],
      repos: [{ owner: 'me', fullName: 'me/fk', forkCheck: 'fork', forkParentOwner: 'ACME' }],
    });
    const r = await svc.classify('w', [{ owner: 'me', fullName: 'me/fk' }]);
    expect(r.profile).toBe('work');
    expect(calls.forkInfo).toBe(1);
  });

  it('personal when the row says not_fork; work with reason when row missing or pending', async () => {
    const { svc } = fake({
      owners: ['acme'],
      repos: [
        { owner: 'me', fullName: 'me/ok', forkCheck: 'not_fork' },
        { owner: 'me', fullName: 'me/p', forkCheck: 'pending' },
      ],
    });
    expect((await svc.classify('w', [{ owner: 'me', fullName: 'me/ok' }])).profile).toBe('personal');
    expect((await svc.classify('w', [{ owner: 'me', fullName: 'me/p' }])).reason).toMatch(/not checked/);
    const gone = await svc.classify('w', [{ owner: 'me', fullName: 'me/gone' }]);
    expect(gone.profile).toBe('work');
    expect(gone.reason).toBeTruthy();
  });

  it('no repos (manual eval case) is personal', async () => {
    const { svc } = fake({ owners: ['acme'] });
    expect((await svc.resolveRoute(cfg, ctx([]))).profile).toBe('personal');
  });

  it('owners set: personal repo is enforced and remapped to OpenRouter personal models (AC-28)', async () => {
    const { svc } = fake({ owners: ['acme'], personalModels: { review: 'p/r', cheap: 'p/c' } });
    const subj = [{ owner: 'me', fullName: 'me/a', forkCheck: 'not_fork' as const }];
    const r = await svc.resolveRoute({ provider: 'anthropic', model: 'claude-x' }, ctx(subj, 'cheap'));
    // expected: personal, locked to openrouter, custom cheap model, remap recorded
    expect(r).toMatchObject({ profile: 'personal', provider: 'openrouter', model: 'p/c', enforced: true });
    expect(r.remappedFrom).toEqual({ provider: 'anthropic', model: 'claude-x' });
  });

  it('owners set: no repos (manual eval case) is personal and enforced', async () => {
    const { svc } = fake({ owners: ['acme'] });
    const r = await svc.resolveRoute({ provider: 'openai', model: 'g' }, ctx([]));
    expect(r).toMatchObject({ profile: 'personal', provider: 'openrouter', model: 'anthropic/claude-sonnet-5-5', enforced: true });
  });

  it('owners empty: personal stays as configured, not enforced (AC-18)', async () => {
    const { svc } = fake({ owners: [] });
    const r = await svc.resolveRoute({ provider: 'anthropic', model: 'claude-x' }, ctx([{ owner: 'me', fullName: 'me/a' }]));
    expect(r).toMatchObject({ profile: 'personal', provider: 'anthropic', model: 'claude-x', remappedFrom: null });
    expect(r.enforced).toBeFalsy();
  });

  it('reads settings again on every call (AC-3)', async () => {
    const state = { owners: [] as string[] };
    const { svc } = fake(state);
    const subj = [{ owner: 'acme', fullName: 'acme/a', forkCheck: 'not_fork' as const }];
    expect((await svc.resolveRoute(cfg, ctx(subj))).profile).toBe('personal');
    state.owners = ['acme'];
    expect((await svc.resolveRoute(cfg, ctx(subj))).profile).toBe('work');
    expect(await svc.tokenClassFor('ACME')).toBe('work');
  });

  it('a PR-body reference to a known fork of a work repo is work (AC-2c)', async () => {
    const { svc, calls } = fake({
      owners: ['acme'],
      repos: [{ owner: 'colleague', fullName: 'colleague/api', forkCheck: 'fork', forkParentOwner: 'friend', forkSourceOwner: 'ACME' }],
    });
    const r = await svc.classify('w', [
      { owner: 'me', fullName: 'me/app', forkCheck: 'not_fork' },
      { owner: 'Colleague', fullName: 'Colleague/API', ref: true },
    ]);
    // expected: the stored fork root (stored as colleague/api, written as Colleague/API in the PR body) is a work owner, so the whole context is work
    expect(r.profile).toBe('work');
    // expected: one DB lookup for the reference
    expect(calls.forkInfo).toBe(1);
  });

  it('a PR-body reference to an unknown repo is personal, a studio repo missing from the DB stays work (AC-2c)', async () => {
    const { svc } = fake({ owners: ['acme'] });
    const ref = await svc.classify('w', [
      { owner: 'me', fullName: 'me/app', forkCheck: 'not_fork' },
      { owner: 'vercel', fullName: 'vercel/next.js', ref: true },
    ]);
    // expected: a link to an unknown public repo does not move a personal PR to the work key
    expect(ref.profile).toBe('personal');
    const studio = await svc.classify('w', [{ owner: 'me', fullName: 'me/unknown' }]);
    // expected: without the ref flag the old fail-safe holds
    expect(studio.profile).toBe('work');
  });

  it('two stored rows that differ only by case: the stricter one wins', async () => {
    const { svc } = fake({
      owners: ['acme'],
      repos: [
        { owner: 'me', fullName: 'me/fk', forkCheck: 'not_fork' },
        { owner: 'Me', fullName: 'Me/FK', forkCheck: 'pending' },
      ],
    });
    const r = await svc.classify('w', [{ owner: 'me', fullName: 'me/fk' }]);
    // expected: the pending row is not hidden by the resolved one, so the result is work (fail safe)
    expect(r.profile).toBe('work');
  });
});
