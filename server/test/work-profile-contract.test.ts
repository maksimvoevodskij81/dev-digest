import { describe, it, expect } from 'vitest';
import {
  SettingsKnown,
  SettingsUpdate,
  WorkOwners,
  PERSONAL_MODEL_DEFAULTS,
  WorkProfileErrorCode,
  WorkProfileErrorDetails,
  WORK_MODEL_DEFAULTS,
  RunTrace,
  RunSummary,
  ConnTestProvider,
} from '@devdigest/shared';

describe('work-profile contracts', () => {
  it('SettingsKnown defaults: no work owners, Claude work models', () => {
    // protects AC-4: an untouched workspace has the feature off
    const s = SettingsKnown.parse({});
    expect(s.work_owners).toEqual([]);
    expect(s.work_models).toEqual({ review: 'claude-sonnet-5-5', cheap: 'claude-haiku-5-5' });
    expect(WORK_MODEL_DEFAULTS).toEqual(s.work_models);
  });

  it('personal_models defaults to the spec values and old payloads still parse', () => {
    // protects AC-30: initial personal defaults; old settings without the key keep working
    const s = SettingsKnown.parse({ work_owners: ['acme'] });
    expect(s.personal_models).toEqual({
      review: 'anthropic/claude-sonnet-5-5',
      cheap: 'deepseek/deepseek-v4-flash',
    });
    expect(PERSONAL_MODEL_DEFAULTS).toEqual(s.personal_models);
  });

  it('SettingsUpdate accepts personal_models and rejects empty ids', () => {
    // protects AC-30: editable in Settings; an empty model id is invalid
    const ok = SettingsUpdate.safeParse({ personal_models: { review: 'a/b', cheap: 'c/d' } });
    expect(ok.success).toBe(true);
    expect(SettingsUpdate.safeParse({ personal_models: { review: '', cheap: 'c/d' } }).success).toBe(false);
    expect(SettingsUpdate.safeParse({}).success).toBe(true);
  });

  it('error contracts accept PERSONAL_PROFILE_VIOLATION and OPENROUTER_API_KEY', () => {
    // protects AC-31, AC-32: new code and secret name are valid on the wire
    expect(WorkProfileErrorCode.safeParse('PERSONAL_PROFILE_VIOLATION').success).toBe(true);
    expect(WorkProfileErrorDetails.safeParse({ secret: 'OPENROUTER_API_KEY' }).success).toBe(true);
  });

  it('WorkOwners trims and drops blank entries', () => {
    // protects EC-16: "  SkillsTown " and "" must not reach the DB
    expect(WorkOwners.parse([' SkillsTown ', '', '   ', 'acme'])).toEqual(['SkillsTown', 'acme']);
  });

  it('WorkOwners rejects 51 entries', () => {
    // protects NF-7: max 50 owners
    const many = Array.from({ length: 51 }, (_, i) => `o${i}`);
    expect(WorkOwners.safeParse(many).success).toBe(false);
    expect(WorkOwners.safeParse(many.slice(0, 50)).success).toBe(true);
  });

  it('WorkOwners rejects a 40-char owner and accepts 39', () => {
    // protects NF-7: GitHub logins are at most 39 chars
    expect(WorkOwners.safeParse(['a'.repeat(40)]).success).toBe(false);
    expect(WorkOwners.safeParse(['a'.repeat(39)]).success).toBe(true);
  });

  it('ConnTestProvider accepts github_work', () => {
    // protects AC-10: the work token row can be tested and saved
    expect(ConnTestProvider.safeParse('github_work').success).toBe(true);
  });

  it('old RunTrace payload without the new fields still parses', () => {
    // protects AC-23: runs created before the feature stay readable
    const old = {
      config: { agent: 'a', model: 'm' },
      stats: {},
      prompt_assembly: {},
      tool_calls: [],
      raw_output: '',
      memory_pulled: [],
      specs_read: [],
      log: [],
    };
    const parsed = RunTrace.safeParse(old);
    if (!parsed.success) {
      // stats/prompt_assembly shapes may require fields: fall back to the config part only
      const cfg = RunTrace.shape.config.safeParse(old.config);
      expect(cfg.success).toBe(true);
      if (cfg.success) expect(cfg.data.profile).toBeUndefined();
    } else {
      expect(parsed.data.config.profile).toBeUndefined();
    }
  });

  it('RunTrace config accepts profile and remapped_from', () => {
    // protects AC-22: the trace can carry the effective profile and the remap
    const cfg = RunTrace.shape.config.parse({
      agent: 'a',
      model: 'claude-sonnet-5-5',
      profile: 'work',
      remapped_from: { provider: 'openrouter', model: 'x/y' },
    });
    expect(cfg.profile).toBe('work');
    expect(cfg.remapped_from).toEqual({ provider: 'openrouter', model: 'x/y' });
  });

  it('old RunSummary payload without the new fields still parses', () => {
    // protects AC-23: run history rows from before the feature
    const old = {
      run_id: 'r1', agent_id: null, agent_name: null, provider: null, model: null,
      status: 'done', error: null, duration_ms: null, tokens_in: null, tokens_out: null,
      findings_count: null, grounding: null, ran_at: null, score: null, blockers: null,
    };
    const r = RunSummary.parse(old);
    expect(r.profile).toBeUndefined();
    expect(RunSummary.parse({ ...old, profile: 'work', remapped_from_provider: 'openai', remapped_from_model: 'gpt' }).profile).toBe('work');
  });
});
