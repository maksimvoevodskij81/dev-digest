import { describe, expect, it } from 'vitest';
import { estimateCost } from '../src/adapters/llm/pricing.js';

describe('estimateCost', () => {
  it.each([
    ['claude-opus-5-6', 24],
    ['claude-sonnet-5-6', 12],
  ])('prices %s', (model, usd) => {
    // one million tokens in and one million out cost the two list prices together
    expect(estimateCost(model, 1_000_000, 1_000_000)).toBeCloseTo(usd, 9);
  });
});
