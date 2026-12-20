import { describe, it, expect } from 'vitest';
import { PERSONAL_MODEL_DEFAULTS, WORK_MODEL_DEFAULTS } from '@devdigest/shared';
import {
  classifyRepo,
  combineProfiles,
  isWorkOwner,
  mapRoute,
  normalizeOwners,
  parseWorkSettings,
  tokenClassFor,
} from '../src/modules/work-profile/helpers.js';

const OWNERS = ['SkillsTown'];

describe('owner matching', () => {
  it('matches ignoring case and whitespace (EC-1)', () => {
    // AC-2: three spellings all match the stored owner
    for (const o of ['skillstown', 'SkillsTown', ' SKILLSTOWN ']) {
      expect(isWorkOwner(o, OWNERS)).toBe(true);
      expect(tokenClassFor(o, OWNERS)).toBe('work');
    }
    // a different owner stays personal
    expect(tokenClassFor('acme', OWNERS)).toBe('personal');
  });

  it('normalizeOwners drops blanks and duplicates (EC-16)', () => {
    // blanks and case-duplicates collapse to one lowercase entry
    expect(normalizeOwners([' A ', '', '   ', 'a', 'B'])).toEqual(['a', 'b']);
  });
});

describe('classifyRepo', () => {
  const repo = (o: Partial<Parameters<typeof classifyRepo>[0]>) => ({
    owner: 'me',
    fullName: 'me/x',
    ...o,
  });

  it('empty owners -> personal always (AC-4)', () => {
    // even a pending fork stays personal while the feature is off
    expect(classifyRepo(repo({ forkCheck: 'pending' }), []).profile).toBe('personal');
    expect(classifyRepo(repo({ owner: 'SkillsTown' }), []).profile).toBe('personal');
  });

  it('owner match -> work', () => {
    expect(classifyRepo(repo({ owner: 'skillstown', forkCheck: 'not_fork' }), OWNERS).profile).toBe('work');
  });

  it('fork parent match -> work (EC-2)', () => {
    const r = classifyRepo(repo({ forkCheck: 'fork', forkParentOwner: 'SkillsTown' }), OWNERS);
    expect(r.profile).toBe('work');
    expect(r.reason).toMatch(/fork parent/);
  });

  it('fork with personal parent and personal root, and not_fork -> personal', () => {
    // both parent and root are known and not work, so the repo is personal
    expect(
      classifyRepo(repo({ forkCheck: 'fork', forkParentOwner: 'other', forkSourceOwner: 'other2' }), OWNERS).profile,
    ).toBe('personal');
    // a plain repo that is not a fork is personal
    expect(classifyRepo(repo({ forkCheck: 'not_fork' }), OWNERS).profile).toBe('personal');
  });

  it('fork of a fork: personal parent but work root -> work (AC-2b)', () => {
    const r = classifyRepo(
      repo({ forkCheck: 'fork', forkParentOwner: 'friend', forkSourceOwner: 'SkillsTown' }),
      OWNERS,
    );
    // the work owner at the fork root makes the repo work
    expect(r.profile).toBe('work');
    // the reason names the fork root
    expect(r.reason).toMatch(/fork root/);
  });

  it('fork with unknown root owner and personal parent -> work with a reason (fail safe)', () => {
    const r = classifyRepo(repo({ forkCheck: 'fork', forkParentOwner: 'friend', forkSourceOwner: null }), OWNERS);
    // the root was never checked, so it cannot be cleared
    expect(r.profile).toBe('work');
    // the reason says the root is not checked yet
    expect(r.reason).toMatch(/fork root not checked/);
  });

  it('fork whose root GitHub did not return (stored as empty) -> work (fail safe)', () => {
    const r = classifyRepo(repo({ forkCheck: 'fork', forkParentOwner: 'friend', forkSourceOwner: '' }), OWNERS);
    // expected: a private or deleted root cannot be cleared, so the repo stays work
    expect(r.profile).toBe('work');
  });

  it('pending / failed / unknown -> work with a reason (fail safe)', () => {
    for (const forkCheck of ['pending', 'failed', undefined] as const) {
      const r = classifyRepo(repo({ forkCheck }), OWNERS);
      expect(r.profile).toBe('work');
      expect(r.reason).toBeTruthy();
    }
    // a fork without a recorded parent is also fail safe
    expect(classifyRepo(repo({ forkCheck: 'fork', forkParentOwner: null }), OWNERS).profile).toBe('work');
  });

  it('combineProfiles: any work repo makes the whole context work, none is personal', () => {
    expect(combineProfiles([]).profile).toBe('personal');
    expect(
      combineProfiles([
        { profile: 'personal', reason: null },
        { profile: 'work', reason: 'x' },
      ]),
    ).toEqual({ profile: 'work', reason: 'x' });
  });
});

describe('mapRoute', () => {
  const base = { workModels: WORK_MODEL_DEFAULTS };

  it('personal keeps the configured provider and model (AC-18)', () => {
    const r = mapRoute({ ...base, profile: 'personal', tier: 'review', configured: { provider: 'openrouter', model: 'm' } });
    expect(r).toMatchObject({ provider: 'openrouter', model: 'm', remappedFrom: null });
  });

  it('work + anthropic agent keeps its model (AC-12)', () => {
    const r = mapRoute({ ...base, profile: 'work', tier: 'review', configured: { provider: 'anthropic', model: 'claude-opus-5-5' } });
    expect(r).toMatchObject({ provider: 'anthropic', model: 'claude-opus-5-5', remappedFrom: null });
  });

  it('work + openrouter agent -> review default (AC-13)', () => {
    const r = mapRoute({ ...base, profile: 'work', tier: 'review', configured: { provider: 'openrouter', model: 'deepseek/x' } });
    expect(r).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet-5-5', remappedFrom: { provider: 'openrouter', model: 'deepseek/x' } });
  });

  it('work + intent default (openrouter deepseek) -> cheap default (AC-14, EC-7)', () => {
    const r = mapRoute({ ...base, profile: 'work', tier: 'cheap', configured: { provider: 'openrouter', model: 'deepseek/deepseek-v4-flash' } });
    expect(r.model).toBe('claude-haiku-5-5');
  });

  it('conventions tier review uses the review default (AC-14)', () => {
    const r = mapRoute({ ...base, profile: 'work', tier: 'review', configured: { provider: 'openai', model: 'gpt' } });
    expect(r.model).toBe('claude-sonnet-5-5');
  });

  it('custom work models are used (AC-15)', () => {
    const r = mapRoute({ profile: 'work', tier: 'cheap', configured: { provider: 'openai', model: 'g' }, workModels: { review: 'r1', cheap: 'c1' } });
    expect(r.model).toBe('c1');
  });
});

describe('mapRoute personal (AC-18, AC-28, AC-29)', () => {
  const base = { profile: 'personal' as const, tier: 'review' as const, workModels: WORK_MODEL_DEFAULTS };

  it('not enforced (owners empty): unchanged for every provider, no remap (AC-18)', () => {
    // anthropic and openai stay as configured; openrouter too
    for (const provider of ['anthropic', 'openai', 'openrouter'] as const) {
      const r = mapRoute({ ...base, configured: { provider, model: 'm' } });
      expect(r).toMatchObject({ profile: 'personal', provider, model: 'm', remappedFrom: null });
      expect(r.enforced).toBeUndefined();
    }
  });

  it('enforced: openrouter keeps its model (AC-28)', () => {
    const r = mapRoute({ ...base, enforced: true, configured: { provider: 'openrouter', model: 'x/y' } });
    expect(r).toMatchObject({ provider: 'openrouter', model: 'x/y', remappedFrom: null, enforced: true });
  });

  it('enforced: anthropic/openai remap to the personal tier default (AC-28, AC-29)', () => {
    const rev = mapRoute({ ...base, enforced: true, configured: { provider: 'anthropic', model: 'claude-x' } });
    expect(rev).toMatchObject({ provider: 'openrouter', model: 'anthropic/claude-sonnet-5-5', enforced: true });
    expect(rev.remappedFrom).toEqual({ provider: 'anthropic', model: 'claude-x' });
    const cheap = mapRoute({ ...base, tier: 'cheap', enforced: true, configured: { provider: 'openai', model: 'g' } });
    expect(cheap).toMatchObject({ provider: 'openrouter', model: 'deepseek/deepseek-v4-flash' });
  });

  it('enforced: custom personal models are used', () => {
    const r = mapRoute({
      ...base,
      tier: 'cheap',
      enforced: true,
      personalModels: { review: 'r1', cheap: 'c1' },
      configured: { provider: 'openai', model: 'g' },
    });
    expect(r.model).toBe('c1');
  });
});

describe('parseWorkSettings', () => {
  it('falls back to defaults for missing or bad values', () => {
    const P = PERSONAL_MODEL_DEFAULTS;
    expect(parseWorkSettings({})).toEqual({ owners: [], models: WORK_MODEL_DEFAULTS, personalModels: P });
    expect(parseWorkSettings({ owners: 'nope', models: { review: '' } })).toEqual({
      owners: [],
      models: WORK_MODEL_DEFAULTS,
      personalModels: P,
    });
    expect(parseWorkSettings({ owners: [' A ', ''], models: { review: 'r', cheap: 'c' } })).toEqual({
      owners: ['a'],
      models: { review: 'r', cheap: 'c' },
      personalModels: P,
    });
  });

  it('reads personal models, falls back on bad values (AC-30)', () => {
    // valid value is kept, empty review is invalid and falls back to the defaults
    expect(parseWorkSettings({ personalModels: { review: 'p/r', cheap: 'p/c' } }).personalModels).toEqual({ review: 'p/r', cheap: 'p/c' });
    expect(parseWorkSettings({ personalModels: { review: '', cheap: 'x' } }).personalModels).toEqual(PERSONAL_MODEL_DEFAULTS);
  });
});
