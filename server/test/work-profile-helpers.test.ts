import { describe, it, expect } from 'vitest';
import { WORK_MODEL_DEFAULTS } from '@devdigest/shared';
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

  it('fork of an unrelated parent and not_fork -> personal', () => {
    expect(classifyRepo(repo({ forkCheck: 'fork', forkParentOwner: 'other' }), OWNERS).profile).toBe('personal');
    expect(classifyRepo(repo({ forkCheck: 'not_fork' }), OWNERS).profile).toBe('personal');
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

describe('parseWorkSettings', () => {
  it('falls back to defaults for missing or bad values', () => {
    expect(parseWorkSettings({})).toEqual({ owners: [], models: WORK_MODEL_DEFAULTS });
    expect(parseWorkSettings({ owners: 'nope', models: { review: '' } })).toEqual({ owners: [], models: WORK_MODEL_DEFAULTS });
    expect(parseWorkSettings({ owners: [' A ', ''], models: { review: 'r', cheap: 'c' } })).toEqual({
      owners: ['a'],
      models: { review: 'r', cheap: 'c' },
    });
  });
});
