import { describe, it, expect } from 'vitest';
import type { Container } from '../src/platform/container.js';
import { defaultFeatureModel, resolveFeatureModel } from '../src/modules/settings/feature-models.js';

/** Hermetic: `container.db.select().from().where()` is stubbed to return settings rows. */
function containerWithSettings(rows: { key: string; value: unknown }[]): Container {
  return {
    db: { select: () => ({ from: () => ({ where: async () => rows }) }) },
  } as unknown as Container;
}

describe('feature-models: review_intent default', () => {
  it('defaults to openrouter / deepseek-v4-flash, not the stale vendored openai/gpt-4.1', () => {
    // Protects the D1 override: the effective default must be the cheap DeepSeek model.
    expect(defaultFeatureModel('review_intent')).toEqual({
      provider: 'openrouter',
      model: 'deepseek/deepseek-v4-flash',
    });
  });

  it('resolveFeatureModel returns the default when the workspace has no override', async () => {
    // Protects the fallback path: no settings rows -> registry default.
    const choice = await resolveFeatureModel(containerWithSettings([]), 'ws', 'review_intent');
    expect(choice).toEqual({ provider: 'openrouter', model: 'deepseek/deepseek-v4-flash' });
  });

  it('a workspace override row wins over the default', async () => {
    // Protects the Settings UI: a user-picked model must beat the built-in default.
    const c = containerWithSettings([
      {
        key: 'feature_models',
        value: { review_intent: { provider: 'openai', model: 'gpt-4.1-mini' } },
      },
    ]);
    const choice = await resolveFeatureModel(c, 'ws', 'review_intent');
    expect(choice).toEqual({ provider: 'openai', model: 'gpt-4.1-mini' });
  });
});
