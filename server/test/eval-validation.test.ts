import { describe, it, expect } from 'vitest';
import type { EvalExpectation } from '@devdigest/shared/contracts/eval-pipeline.js';
import { validateCase, caseNameFromTitle, expectationOutsideDiff } from '../src/modules/eval/validation.js';
import { diffTextFromPrFiles, reduceToFile, filesInDiff, newSideLines, parseUnifiedDiff } from '../src/modules/eval/diff.js';
import { MAX_CASE_DIFF_CHARS } from '../src/modules/eval/constants.js';
import { ConflictError, MissingKeyError } from '../src/platform/errors.js';

const PATCH = '@@ -1,2 +1,3 @@\n a\n+b\n c';
const DIFF = diffTextFromPrFiles([{ path: 'src/a.ts', patch: PATCH }]); // new-side lines 1..3

const exp = (over: Partial<EvalExpectation> = {}): EvalExpectation => ({
  id: 'e1', kind: 'must_find', file: 'src/a.ts', start_line: 2, end_line: 2,
  severity: null, category: null, note: null, ...over,
});
const input = (over: { name?: string; diff?: string; expectations?: EvalExpectation[]; strict?: boolean } = {}) => ({
  name: over.name ?? 'case-1',
  diff: over.diff ?? DIFF,
  expected: { expectations: over.expectations ?? [exp()], strict: over.strict ?? false },
});

describe('validateCase (AC-16)', () => {
  it('valid case has no reasons', () => {
    // expect: a well-formed case passes
    expect(validateCase(input())).toEqual([]);
  });
  it('empty name', () => {
    expect(validateCase(input({ name: '  ' }))).toEqual(['Name is empty']);
  });
  it('name not unique within the owner', () => {
    const r = validateCase(input({ name: 'Case-1' }), ['case-1']);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatch(/already used/);
  });
  it('diff cannot be parsed / has no file', () => {
    const r = validateCase(input({ diff: 'hello world', expectations: [], strict: true }));
    expect(r).toEqual(['Diff cannot be parsed or contains no file']);
  });
  it('expectation file not in diff', () => {
    const r = validateCase(input({ expectations: [exp({ file: 'other.ts' })] }));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatch(/other\.ts is not in the diff/);
  });
  it('start > end', () => {
    const r = validateCase(input({ expectations: [exp({ start_line: 3, end_line: 2 })] }));
    expect(r[0]).toMatch(/start line is after end line/);
  });
  it('line < 1', () => {
    const r = validateCase(input({ expectations: [exp({ start_line: 0, end_line: 1 })] }));
    expect(r[0]).toMatch(/>= 1/);
  });
  it('range does not intersect any hunk', () => {
    const r = validateCase(input({ expectations: [exp({ start_line: 50, end_line: 60 })] }));
    expect(r[0]).toMatch(/not inside any hunk/);
  });
  it('must_find and must_not_flag overlap', () => {
    const r = validateCase(input({
      expectations: [exp(), exp({ id: 'e2', kind: 'must_not_flag', start_line: 2, end_line: 3 })],
    }));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatch(/overlap/);
  });
  it('no expectation and not strict; strict with none is fine', () => {
    expect(validateCase(input({ expectations: [] }))).toEqual(['Case has no expectation and is not strict']);
    expect(validateCase(input({ expectations: [], strict: true }))).toEqual([]);
  });
  it('reports several reasons at once', () => {
    expect(validateCase(input({ name: '', expectations: [] })).length).toBe(2);
  });
});

describe('expectationOutsideDiff (AC-10)', () => {
  const d = parseUnifiedDiff(DIFF);
  it('null inside, reason outside', () => {
    expect(expectationOutsideDiff(d, { file: 'src/a.ts', start_line: 2, end_line: 2 })).toBeNull();
    expect(expectationOutsideDiff(d, { file: 'src/a.ts', start_line: 9, end_line: 9 })).toMatch(/hunk/);
    expect(expectationOutsideDiff(d, { file: 'x.ts', start_line: 1, end_line: 1 })).toMatch(/not in the diff/);
  });
});

describe('caseNameFromTitle (AC-3)', () => {
  it('kebab-case', () => {
    expect(caseNameFromTitle('SQL Injection in  login() handler!')).toBe('sql-injection-in-login-handler');
  });
  it('name kebab <= 60, no trailing dash', () => {
    const n = caseNameFromTitle('word '.repeat(30));
    expect(n.length).toBeLessThanOrEqual(60);
    expect(n).not.toMatch(/-$/);
    expect(n).toMatch(/^[a-z0-9-]+$/);
  });
});

describe('diff helpers (AC-6, AC-7)', () => {
  it('assembles like diffFromPrFiles and skips files without patch', () => {
    const text = diffTextFromPrFiles([
      { path: 'a.ts', patch: PATCH },
      { path: 'bin.png', patch: null },
    ]);
    expect(filesInDiff(parseUnifiedDiff(text))).toEqual(['a.ts']);
  });
  it('diff > 200 000 reduced to the finding file', () => {
    const big = '@@ -1,1 +1,1 @@\n+' + 'x'.repeat(MAX_CASE_DIFF_CHARS);
    const files = [
      { path: 'big.ts', patch: big },
      { path: 'small.ts', patch: PATCH },
    ];
    expect(diffTextFromPrFiles(files).length).toBeGreaterThan(MAX_CASE_DIFF_CHARS);
    const reduced = reduceToFile(files, 'small.ts');
    expect(reduced.length).toBeLessThan(MAX_CASE_DIFF_CHARS);
    expect(filesInDiff(parseUnifiedDiff(reduced))).toEqual(['small.ts']);
  });
  it('newSideLines', () => {
    expect([...newSideLines(parseUnifiedDiff(DIFF), 'src/a.ts')]).toEqual([1, 2, 3]);
  });
});

describe('typed errors', () => {
  it('MissingKeyError is 422 missing_api_key', () => {
    const e = new MissingKeyError('openai');
    expect(e.statusCode).toBe(422);
    expect(e.code).toBe('missing_api_key');
    expect(e.details).toEqual({ provider: 'openai' });
    expect(e.message).toMatch(/Settings/);
  });
  it('ConflictError is 409 conflict', () => {
    const e = new ConflictError('PR changed, regenerate the preview', { a: 1 });
    expect([e.statusCode, e.code, e.details]).toEqual([409, 'conflict', { a: 1 }]);
  });
});
