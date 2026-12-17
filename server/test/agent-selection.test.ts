import { describe, it, expect } from 'vitest';
import { validateAgentSelection } from '../src/modules/reviews/agent-selection.js';

const known = new Set(['a', 'b', 'c', 'd', 'e', 'f']);

describe('validateAgentSelection', () => {
  it('accepts a valid pick and keeps the order', () => {
    // selection order is stored, so it must come back unchanged
    expect(validateAgentSelection(['c', 'a'], known, 5)).toEqual({ ok: true, ids: ['c', 'a'] });
  });
  it('empty', () => {
    expect(validateAgentSelection([], known, 5)).toEqual({ ok: false, reason: 'empty' });
  });
  it('too_many', () => {
    const r = validateAgentSelection(['a', 'b', 'c', 'd', 'e', 'f'], known, 5);
    expect(r).toEqual({ ok: false, reason: 'too_many' });
  });
  it('unknown', () => {
    expect(validateAgentSelection(['a', 'zzz'], known, 5)).toEqual({ ok: false, reason: 'unknown', detail: ['zzz'] });
  });
  it('duplicate', () => {
    expect(validateAgentSelection(['a', 'a'], known, 5)).toEqual({ ok: false, reason: 'duplicate', detail: ['a'] });
  });
});
