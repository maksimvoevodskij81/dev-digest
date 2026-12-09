import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  aggregateRun,
  caseOutcome,
  normalizePath,
  rangesOverlap,
  scoreExecution,
  type AggregateExecution,
  type ScoredFindingInput,
} from '../src/modules/eval/scoring.js';
import { MockLLMProvider } from '../src/adapters/mocks.js';

afterEach(() => vi.restoreAllMocks());

type Kind = 'must_find' | 'must_not_flag';
const exp = (id: string, kind: Kind, file: string, start: number, end: number) => ({
  id,
  kind,
  file,
  start_line: start,
  end_line: end,
  severity: null,
  category: null,
  note: null,
});
const fnd = (file: string, start: number, end: number): ScoredFindingInput => ({
  file,
  start_line: start,
  end_line: end,
  severity: 'medium',
  category: 'bug',
  title: 't',
});
const spec = (expectations: ReturnType<typeof exp>[], strict = false) => ({ expectations, strict });

describe('normalizePath / rangesOverlap', () => {
  it('./ and / prefixes', () => {
    // Expected: one leading "./" or "/" is removed, nothing else.
    expect(normalizePath('./a/b.ts')).toBe('a/b.ts');
    expect(normalizePath('/a/b.ts')).toBe('a/b.ts');
    expect(normalizePath('a/b.ts')).toBe('a/b.ts');
    const r = scoreExecution({
      expected: spec([exp('m', 'must_find', 'src/a.ts', 5, 8)]),
      findings: [fnd('./src/a.ts', 6, 6)],
      dropped: 0,
    });
    expect(r.found).toBe(1);
    expect(scoreExecution({
      expected: spec([exp('m', 'must_find', '/src/a.ts', 5, 8)]),
      findings: [fnd('src/a.ts', 8, 9)],
      dropped: 0,
    }).found).toBe(1);
  });

  it('ranges are inclusive and reordered', () => {
    // Expected: touching ends overlap; reversed ranges are ordered first.
    expect(rangesOverlap(1, 5, 5, 9)).toBe(true);
    expect(rangesOverlap(1, 4, 5, 9)).toBe(false);
    expect(rangesOverlap(9, 5, 1, 5)).toBe(true);
  });
});

describe('scoreExecution matching', () => {
  it('found on same file + overlapping lines', () => {
    const r = scoreExecution({
      expected: spec([exp('m', 'must_find', 'a.ts', 10, 20)]),
      findings: [fnd('a.ts', 15, 30)],
      dropped: 0,
    });
    // Expected: found, TP, recall 1, precision 1, pass.
    expect([r.found, r.missed, r.tp, r.fp, r.recall, r.precision, r.pass]).toEqual([1, 0, 1, 0, 1, 1, true]);
    expect(r.findings[0]).toMatchObject({ label: 'tp', matched: ['m'] });
    expect(r.expectations).toEqual([{ id: 'm', kind: 'must_find', hit: true }]);
  });

  it('not found on other file / adjacent lines', () => {
    const e = spec([exp('m', 'must_find', 'a.ts', 10, 20)]);
    const other = scoreExecution({ expected: e, findings: [fnd('b.ts', 10, 20)], dropped: 0 });
    const adjacent = scoreExecution({ expected: e, findings: [fnd('a.ts', 21, 25)], dropped: 0 });
    // Expected: not found, recall 0, finding unlabeled (non-strict), execution fails.
    for (const r of [other, adjacent]) {
      expect([r.found, r.missed, r.tp, r.unlabeled, r.recall, r.precision, r.pass]).toEqual([0, 1, 0, 1, 0, null, false]);
    }
  });

  it('must_not_flag hit lowers precision', () => {
    const r = scoreExecution({
      expected: spec([exp('m', 'must_find', 'a.ts', 1, 3), exp('n', 'must_not_flag', 'a.ts', 50, 60)]),
      findings: [fnd('a.ts', 2, 2), fnd('a.ts', 55, 55)],
      dropped: 0,
    });
    // Expected: TP 1, FP 1, precision 0.5, recall 1, but the execution fails.
    expect([r.tp, r.fp, r.precision, r.recall, r.pass]).toEqual([1, 1, 0.5, 1, false]);
    expect(r.findings[1]).toMatchObject({ label: 'fp', matched: ['n'] });
    expect(r.expectations.find((x) => x.id === 'n')?.hit).toBe(true);
  });

  it('unlabeled ignored unless strict', () => {
    const expectations = [exp('m', 'must_find', 'a.ts', 1, 3)];
    const findings = [fnd('a.ts', 2, 2), fnd('z.ts', 1, 1)];
    const loose = scoreExecution({ expected: spec(expectations), findings, dropped: 0 });
    const strict = scoreExecution({ expected: spec(expectations, true), findings, dropped: 0 });
    // Expected: loose -> unlabeled 1, precision 1, pass. Strict -> that finding is FP, precision 0.5, fail.
    expect([loose.unlabeled, loose.fp, loose.precision, loose.pass]).toEqual([1, 0, 1, true]);
    expect([strict.unlabeled, strict.fp, strict.precision, strict.pass]).toEqual([0, 1, 0.5, false]);
  });

  it('zero findings -> grounding null', () => {
    const r = scoreExecution({ expected: spec([exp('m', 'must_find', 'a.ts', 1, 3)]), findings: [], dropped: 0 });
    // Expected: grounding null, precision null, recall 0, fail.
    expect([r.grounding_pass_rate, r.precision, r.recall, r.pass]).toEqual([null, null, 0, false]);
  });

  it('no must_find -> recall null; clean run passes', () => {
    const r = scoreExecution({ expected: spec([exp('n', 'must_not_flag', 'a.ts', 1, 3)]), findings: [], dropped: 0 });
    // Expected: recall null (zero denominator), pass.
    expect([r.recall, r.pass]).toEqual([null, true]);
  });

  it('two findings on one must_find = 2 TP, found once', () => {
    const r = scoreExecution({
      expected: spec([exp('m', 'must_find', 'a.ts', 1, 10)]),
      findings: [fnd('a.ts', 2, 3), fnd('a.ts', 4, 5)],
      dropped: 0,
    });
    // Expected: tp 2, found 1, recall 1 (counted once), precision 1.
    expect([r.tp, r.found, r.recall, r.precision]).toEqual([2, 1, 1, 1]);
  });

  it('one finding overlapping two must_find = one TP, both found', () => {
    const r = scoreExecution({
      expected: spec([exp('a', 'must_find', 'a.ts', 1, 5), exp('b', 'must_find', 'a.ts', 6, 9)]),
      findings: [fnd('a.ts', 4, 7)],
      dropped: 0,
    });
    // Expected: tp 1, found 2, recall 1.
    expect([r.tp, r.found, r.recall]).toEqual([1, 2, 1]);
    expect(r.findings[0]?.matched).toEqual(['a', 'b']);
  });

  it('all citations dropped -> grounding 0, recall 0', () => {
    const r = scoreExecution({ expected: spec([exp('m', 'must_find', 'a.ts', 1, 3)]), findings: [], dropped: 3 });
    // Expected: grounding 0 (not null: 0 kept / 3), invalid 3, recall 0, fail.
    expect([r.grounding_pass_rate, r.dropped, r.kept, r.recall, r.pass]).toEqual([0, 3, 0, 0, false]);
  });

  it('grounding = kept / (kept + dropped)', () => {
    const r = scoreExecution({ expected: spec([]), findings: [fnd('a.ts', 1, 1), fnd('a.ts', 2, 2), fnd('a.ts', 3, 3)], dropped: 1 });
    // Expected: 3 / 4.
    expect(r.grounding_pass_rate).toBe(0.75);
  });

  it('one finding spanning a must_find and a must_not_flag = TP and execution fails', () => {
    const r = scoreExecution({
      expected: spec([exp('m', 'must_find', 'a.ts', 1, 5), exp('n', 'must_not_flag', 'a.ts', 6, 9)]),
      findings: [fnd('a.ts', 4, 7)],
      dropped: 0,
    });
    // Expected: counted as TP (must_find wins the label), not FP, but the must_not_flag hit fails the execution.
    expect([r.tp, r.fp, r.found, r.precision, r.pass]).toEqual([1, 0, 1, 1, false]);
    expect(r.findings[0]).toMatchObject({ label: 'tp', matched: ['m', 'n'] });
  });

  it('errored execution: all must_find missed, no precision effect, fail', () => {
    const r = scoreExecution({
      expected: spec([exp('a', 'must_find', 'a.ts', 1, 5), exp('b', 'must_find', 'b.ts', 1, 5)]),
      findings: [fnd('a.ts', 1, 1)],
      dropped: 4,
      error: 'timeout',
    });
    // Expected: findings ignored, missed 2, recall 0, precision and grounding null, error kept.
    expect([r.found, r.missed, r.tp, r.fp, r.kept, r.dropped, r.recall, r.precision, r.grounding_pass_rate, r.pass, r.error])
      .toEqual([0, 2, 0, 0, 0, 0, 0, null, null, false, 'timeout']);
  });
});

describe('caseOutcome', () => {
  it('caseOutcome error > fail > pass', () => {
    // Expected: any error wins, then any fail, pass only when all pass.
    expect(caseOutcome([{ pass: true }, { pass: true }])).toBe('pass');
    expect(caseOutcome([{ pass: true }, { pass: false }])).toBe('fail');
    expect(caseOutcome([{ pass: false }, { pass: false, error: 'boom' }, { pass: true }])).toBe('error');
    expect(caseOutcome([{ pass: true, error: 'x' }])).toBe('error');
    expect(caseOutcome([])).toBe('fail');
  });
});

describe('aggregateRun', () => {
  const ex = (
    case_id: string,
    expectations: ReturnType<typeof exp>[],
    findings: ScoredFindingInput[],
    dropped: number,
    cost: number | null,
    error: string | null = null,
  ): AggregateExecution => ({
    case_id,
    score: scoreExecution({ expected: spec(expectations), findings, dropped, error }),
    cost_usd: cost,
  });

  it('unequal denominators: micro != macro average', () => {
    // Case A: 1 of 1 found, 1 TP, 0 FP. Case B: 1 of 4 found, 1 TP, 3 FP (hits must_not_flag).
    const a = ex('A', [exp('a', 'must_find', 'a.ts', 1, 2)], [fnd('a.ts', 1, 1)], 0, 0.1);
    const b = ex(
      'B',
      [
        exp('b1', 'must_find', 'b.ts', 1, 2),
        exp('b2', 'must_find', 'b.ts', 10, 11),
        exp('b3', 'must_find', 'b.ts', 20, 21),
        exp('b4', 'must_find', 'b.ts', 30, 31),
        exp('x', 'must_not_flag', 'c.ts', 1, 100),
      ],
      [fnd('b.ts', 1, 1), fnd('c.ts', 1, 1), fnd('c.ts', 2, 2), fnd('c.ts', 3, 3)],
      0,
      0.2,
    );
    const { metrics } = aggregateRun([a, b]);
    // Expected micro: recall 2/5 = 0.4 (macro would be (1 + 0.25) / 2 = 0.625);
    // precision 2/5 = 0.4 (macro would be (1 + 0.25) / 2 = 0.625).
    expect(metrics.recall).toBeCloseTo(0.4, 10);
    expect(metrics.precision).toBeCloseTo(0.4, 10);
    expect(metrics.recall).not.toBeCloseTo(0.625, 3);
    expect([metrics.tp, metrics.fp, metrics.missed, metrics.unlabeled]).toEqual([2, 3, 3, 0]);
    expect([metrics.cases_passed, metrics.cases_total]).toEqual([1, 2]);
  });

  it('mixed errored and ok executions', () => {
    const ok = ex('A', [exp('a', 'must_find', 'a.ts', 1, 2)], [fnd('a.ts', 1, 1), fnd('z.ts', 1, 1)], 1, 0.1);
    const err = ex('B', [exp('b1', 'must_find', 'b.ts', 1, 2), exp('b2', 'must_find', 'b.ts', 5, 6)], [], 0, 0.05, 'provider down');
    const { metrics, cost_usd } = aggregateRun([ok, err]);
    // Expected: recall 1/3 (errored case keeps its 2 must_find in the denominator), precision 1/1,
    // grounding 2/3 (errored adds nothing), invalid 1, missed 2, unlabeled 1, 1 of 2 cases passed, cost 0.15.
    expect(metrics).toMatchObject({
      tp: 1, fp: 0, missed: 2, unlabeled: 1, invalid_citations: 1, citations_total: 3, cases_passed: 1, cases_total: 2,
    });
    expect(metrics.recall).toBeCloseTo(1 / 3, 10);
    expect(metrics.precision).toBe(1);
    expect(metrics.grounding_pass_rate).toBeCloseTo(2 / 3, 10);
    expect(cost_usd).toBeCloseTo(0.15, 10);
  });

  it('trials: a case passes only when all trials pass; errored trial makes it an error, not a pass', () => {
    const e = [exp('a', 'must_find', 'a.ts', 1, 2)];
    const pass = ex('A', e, [fnd('a.ts', 1, 1)], 0, 0);
    const fail = ex('A', e, [], 0, 0);
    const other = ex('B', e, [fnd('a.ts', 1, 1)], 0, 0);
    expect(aggregateRun([pass, pass, other]).metrics.cases_passed).toBe(2);
    expect(aggregateRun([pass, fail, other]).metrics.cases_passed).toBe(1);
    expect(aggregateRun([pass, fail, other]).metrics.cases_total).toBe(2);
  });

  it('zero denominators -> null, no executions -> nulls and zero counts', () => {
    const { metrics, cost_usd } = aggregateRun([]);
    // Expected: ratios null, counters 0, cost null (nothing priced).
    expect(metrics).toEqual({
      recall: null, precision: null, grounding_pass_rate: null, invalid_citations: 0, citations_total: 0,
      tp: 0, fp: 0, missed: 0, unlabeled: 0, cases_passed: 0, cases_total: 0,
    });
    expect(cost_usd).toBeNull();
  });

  it('all citations dropped -> grounding 0, recall 0', () => {
    const { metrics } = aggregateRun([ex('A', [exp('a', 'must_find', 'a.ts', 1, 2)], [], 5, 0.1)]);
    // Expected: grounding 0, recall 0, precision null (TP + FP = 0), invalid 5.
    expect([metrics.grounding_pass_rate, metrics.recall, metrics.precision, metrics.invalid_citations]).toEqual([0, 0, null, 5]);
  });

  it('cost null when one execution cost is null', () => {
    const e = [exp('a', 'must_find', 'a.ts', 1, 2)];
    // Expected: a single unknown cost makes the run total unknown; all known -> the sum.
    expect(aggregateRun([ex('A', e, [], 0, 0.1), ex('B', e, [], 0, null), ex('C', e, [], 0, 0.2)]).cost_usd).toBeNull();
    expect(aggregateRun([ex('A', e, [], 0, 0.1), ex('B', e, [], 0, 0.2)]).cost_usd).toBeCloseTo(0.3, 10);
    expect(aggregateRun([ex('A', e, [], 0, 0)]).cost_usd).toBe(0);
  });
});

describe('no LLM', () => {
  it('no LLM: MockLLMProvider prototype spies stay 0 and scoring.ts imports no container/adapters/llm', () => {
    const spies = (['chat', 'structured', 'embed', 'listModels'] as const)
      .filter((m) => typeof (MockLLMProvider.prototype as unknown as Record<string, unknown>)[m] === 'function')
      .map((m) => vi.spyOn(MockLLMProvider.prototype as never, m as never));
    expect(spies.length).toBeGreaterThan(0);

    const e = spec([exp('m', 'must_find', 'a.ts', 1, 3)]);
    aggregateRun([{ case_id: 'A', score: scoreExecution({ expected: e, findings: [fnd('a.ts', 1, 1)], dropped: 0 }), cost_usd: null }]);

    // Expected: scoring never touched the provider.
    for (const s of spies) expect(s).not.toHaveBeenCalled();

    const src = readFileSync(path.resolve(__dirname, '../src/modules/eval/scoring.ts'), 'utf8');
    const imports = [...src.matchAll(/^\s*import[^;]*?from\s+['"]([^'"]+)['"]/gms)].map((m) => m[1]);
    // Expected: only the contract type import remains.
    expect(imports).toEqual(['@devdigest/shared/contracts/eval-pipeline.js']);
    expect(imports.join(' ')).not.toMatch(/container|adapters|llm/);
  });
});
