import { describe, it, expect } from 'vitest';
import { safeErrorMessage } from '../src/modules/eval/redact.js';

describe('safeErrorMessage (AC-73)', () => {
  it('safeErrorMessage masks sk-live key and removes a diff line', () => {
    const diffLine = '+const secret = readSomething(userInput);';
    const err = new Error(`401 with key sk-live-abcdef1234567890\n${diffLine}\nmore`);
    const out = safeErrorMessage(err, [`diff --git a/x b/x\n${diffLine}`]);
    expect(out).not.toContain('sk-live-abcdef1234567890');
    expect(out).toContain('***');
    expect(out).not.toContain('readSomething');
  });
  it('masks Bearer and api_key=', () => {
    expect(safeErrorMessage(new Error('Authorization: Bearer abc.def-123'))).toBe('Authorization: Bearer ***');
    expect(safeErrorMessage(new Error('bad api_key=zzz999 here'))).toBe('bad api_key=*** here');
  });
  it('drops a first line that is untrusted text and keeps the next safe line', () => {
    expect(safeErrorMessage(new Error('PR body line\nprovider timeout'), ['PR body line'])).toBe('provider timeout');
  });
  it('first line only', () => {
    expect(safeErrorMessage(new Error('first\nsecond'))).toBe('first');
  });
  it('<= 200 chars', () => {
    expect(safeErrorMessage(new Error('x'.repeat(500))).length).toBeLessThanOrEqual(200);
  });
  it('handles non-Error values', () => {
    expect(safeErrorMessage(undefined)).toBe('Unknown error');
    expect(safeErrorMessage('plain')).toBe('plain');
  });
});
