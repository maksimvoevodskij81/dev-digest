import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { EvalExecutionResult, EvalFrozenConfig, EvalMetrics, EvalRunSummary } from '@devdigest/shared/contracts/eval-pipeline.js';
import { buildCallout, pickCalloutRuns } from '../src/modules/eval/callout.js';

// Fixed fixtures only: the callout is a pure function, so no clock and no I/O are involved.
const metrics = (m: Partial<EvalMetrics> = {}): EvalMetrics => ({
  recall: 0.5,
  precision: 0.5,
  grounding_pass_rate: 0.5,
  invalid_citations: 0,
  citations_total: 0,
  tp: 0,
  fp: 0,
  missed: 0,
  unlabeled: 0,
  cases_passed: 0,
  cases_total: 0,
  ...m,
});

const run = (id: string, over: Partial<EvalRunSummary> = {}, m: Partial<EvalMetrics> = {}): EvalRunSummary => ({
  id,
  owner_kind: 'agent',
  owner_id: 'a1',
  owner_name: 'Agent',
  status: 'done',
  scope: 'full',
  trials: 1,
  dataset_version: 1,
  case_ids: [],
  prompt_version_label: 'v1',
  model: 'm',
  provider: 'openrouter',
  metrics: metrics(m),
  cost_usd: null,
  duration_ms: null,
  started_at: '2026-12-01T00:00:00.000Z',
  finished_at: null,
  error: null,
  ...over,
});

const config = (over: Partial<EvalFrozenConfig> = {}): EvalFrozenConfig =>
  ({
    agent_id: 'a1',
    agent_version: 1,
    provider: 'openrouter',
    model: 'gpt-4.1-mini',
    system_prompt: 'p',
    strategy: 'single',
    skills: [],
    skill_under_test: null,
    ...over,
  }) as EvalFrozenConfig;

const res = (caseId: string, name: string, outcome: 'pass' | 'fail' | 'error', arm?: 'with' | 'without'): EvalExecutionResult =>
  ({
    case_id: caseId,
    case_name: name,
    trial: 1,
    findings: [],
    expectations: [],
    dropped: 0,
    recall: null,
    precision: null,
    grounding_pass_rate: null,
    pass: outcome === 'pass',
    cost_usd: null,
    duration_ms: 1,
    error: outcome === 'error' ? 'boom' : null,
    arm: arm ?? null,
  }) as EvalExecutionResult;

const call = (
  head: EvalRunSummary,
  base: EvalRunSummary | null,
  extra: Partial<Parameters<typeof buildCallout>[0]> = {},
) =>
  buildCallout({
    head,
    base,
    previousFull: null,
    headConfig: config(),
    baseConfig: config(),
    headResults: [],
    baseResults: [],
    ...extra,
  });

describe('buildCallout metric choice', () => {
  it('recall -0.125 vs precision +0.05 -> recall down', () => {
    const c = call(
      run('h', { prompt_version_label: 'v4' }, { recall: 0.5, precision: 0.55 }),
      run('b', { prompt_version_label: 'v3' }, { recall: 0.625, precision: 0.5 }),
    )!;
    // recall moved the most (12.5 pt) and went down
    expect(c.kind).toBe('moved');
    expect(c.metric).toBe('recall');
    expect(c.direction).toBe('down');
    expect(c.delta).toBeCloseTo(-0.125, 10);
    expect(c.base_value).toBe(0.625);
    expect(c.head_value).toBe(0.5);
    expect([c.base_label, c.head_label]).toEqual(['v3', 'v4']);
  });

  it('tie order: recall, then precision, then grounding', () => {
    const base = run('b', {}, { recall: 0.5, precision: 0.5, grounding_pass_rate: 0.5 });
    // all three move by the same 0.25; recall wins
    expect(call(run('h', {}, { recall: 0.75, precision: 0.75, grounding_pass_rate: 0.75 }), base)!.metric).toBe('recall');
    // recall null: precision wins the tie over grounding
    const b2 = run('b', {}, { recall: null, precision: 0.5, grounding_pass_rate: 0.5 });
    expect(call(run('h', {}, { recall: null, precision: 0.75, grounding_pass_rate: 0.75 }), b2)!.metric).toBe('precision');
  });

  it('null metric is skipped (null in base or head)', () => {
    const c = call(
      run('h', {}, { recall: 0.9, precision: 0.6 }),
      run('b', {}, { recall: null, precision: 0.5 }),
    )!;
    // recall has no base value, so precision (+0.1) is named
    expect(c.metric).toBe('precision');
    expect(c.direction).toBe('up');
  });

  it('all null -> transitions_only', () => {
    const nulls = { recall: null, precision: null, grounding_pass_rate: null };
    const c = call(run('h', {}, nulls), run('b', {}, nulls), {
      baseResults: [res('c1', 'one', 'pass')],
      headResults: [res('c1', 'one', 'fail')],
    })!;
    // no metric is named, but the transition is still listed
    expect(c.kind).toBe('transitions_only');
    expect(c.metric).toBeNull();
    expect(c.delta).toBeNull();
    expect(c.regressed.map((x) => x.case_id)).toEqual(['c1']);
  });

  it('all < 0.005 -> flat', () => {
    const c = call(
      run('h', {}, { recall: 0.5 + 0.004, precision: 0.5 - 0.004, grounding_pass_rate: 0.5 }),
      run('b'),
    )!;
    // nothing moved by 0.5 pt, so no metric is named
    expect(c.kind).toBe('flat');
    expect(c.metric).toBeNull();
    expect(c.direction).toBeNull();
  });

  it('0.005 -> moved', () => {
    const c = call(run('h', {}, { recall: 0.505 }), run('b', {}, { recall: 0.5 }))!;
    // exactly 0.5 pt (with float noise) is a move, not flat
    expect(c.kind).toBe('moved');
    expect(c.metric).toBe('recall');
    expect(c.direction).toBe('up');
  });
});

describe('buildCallout config and dataset', () => {
  it('model change clause (strategy and skills only when changed; other fields ignored)', () => {
    const c = call(run('h'), run('b'), {
      baseConfig: config({ model: 'gpt-4.1-mini', system_prompt: 'old', agent_version: 1 }),
      headConfig: config({ model: 'gpt-4.1', system_prompt: 'new', agent_version: 2 }),
    })!;
    // only the model is named; prompt and agent version changes are not part of the callout
    expect(c.config_changes).toEqual([{ field: 'model', base: 'gpt-4.1-mini', head: 'gpt-4.1' }]);
  });

  it('skills and strategy changes are named', () => {
    const c = call(run('h'), run('b'), {
      baseConfig: config({ strategy: 'single', skills: [{ skill_id: 's', name: 'Sec', version: 1, body: 'x' }] }),
      headConfig: config({ strategy: 'multi' as never, skills: [{ skill_id: 's', name: 'Sec', version: 2, body: 'x' }] }),
    })!;
    // both clauses appear, in the order model, strategy, skills
    expect(c.config_changes.map((x) => x.field)).toEqual(['strategy', 'skills']);
    expect(c.config_changes[1]).toEqual({ field: 'skills', base: 'Sec v1', head: 'Sec v2' });
  });

  it('a stored config without skills reads as no skills instead of throwing', () => {
    const bare = { ...config({}) } as Record<string, unknown>;
    delete bare.skills;
    const c = call(run('h'), run('b'), { baseConfig: bare as never, headConfig: bare as never })!;
    // no crash, and an unchanged (missing) skills list is not reported as a change
    expect(c.config_changes).toEqual([]);
  });

  it('dataset_changed: no comparable -> no transitions, base_run_id = previousFull', () => {
    const prev = run('p', { dataset_version: 2, prompt_version_label: 'v2' });
    const c = call(run('h', { dataset_version: 3 }), null, {
      previousFull: prev,
      baseResults: [res('c1', 'one', 'pass')],
      headResults: [res('c1', 'one', 'fail')],
    })!;
    // "Open compare" points at previousFull; there is no delta and no transition
    expect(c.kind).toBe('dataset_changed');
    expect(c.base_run_id).toBe('p');
    expect(c.dataset).toEqual({ base: 2, head: 3 });
    expect(c.delta).toBeNull();
    expect(c.metric).toBeNull();
    expect(c.regressed).toEqual([]);
  });

  it('no base and no previousFull -> null', () => {
    // fewer than two completed full runs: no callout
    expect(call(run('h'), null)).toBeNull();
  });

  it('newest earlier has other dataset but older comparable exists -> base = comparable (same as AC-22)', () => {
    const head = run('h', { dataset_version: 2 });
    const comparable = run('c', { dataset_version: 2 });
    const newerOtherDataset = run('n', { dataset_version: 1 });
    const picked = pickCalloutRuns({
      latestFull: head,
      previousComparable: comparable,
      previousFull: newerOtherDataset,
    });
    // the AC-22 pair wins over previousFull
    expect(picked.base?.id).toBe('c');
    const c = call(picked.head!, picked.base, { previousFull: picked.previousFull })!;
    expect(c.kind).not.toBe('dataset_changed');
    expect(c.base_run_id).toBe('c');
  });
});

describe('buildCallout transitions', () => {
  const names = (n: number): string[] => Array.from({ length: n }, (_, i) => `case-${i + 1}`);

  it('7 regressed -> 5 + more 2, sorted by name', () => {
    const list = names(7);
    const c = call(run('h'), run('b'), {
      baseResults: [...list].reverse().map((n) => res(n, n, 'pass')),
      headResults: [...list].reverse().map((n) => res(n, n, 'fail')),
    })!;
    // the list is cut at 5 in name order; the rest is only counted
    expect(c.regressed.map((x) => x.case_name)).toEqual(list.slice(0, 5));
    expect(c.more).toEqual({ regressed: 2, fixed: 0, errored: 0 });
  });

  it('fixed, regressed and errored are separate lists', () => {
    const c = call(run('h'), run('b'), {
      baseResults: [res('a', 'a', 'fail'), res('b', 'b', 'pass'), res('c', 'c', 'pass'), res('d', 'd', 'pass')],
      headResults: [res('a', 'a', 'pass'), res('b', 'b', 'fail'), res('c', 'c', 'error'), res('d', 'd', 'pass')],
    })!;
    // fail->pass fixed, pass->fail regressed, any->error errored, unchanged ignored
    expect(c.fixed.map((x) => x.case_id)).toEqual(['a']);
    expect(c.regressed.map((x) => x.case_id)).toEqual(['b']);
    expect(c.errored.map((x) => x.case_id)).toEqual(['c']);
  });

  it('renamed case shows head name', () => {
    const c = call(run('h'), run('b'), {
      baseResults: [res('c1', 'old name', 'pass')],
      headResults: [res('c1', 'new name', 'fail')],
    })!;
    // the frozen head name is shown
    expect(c.regressed).toEqual([{ case_id: 'c1', case_name: 'new name' }]);
  });

  it('absent in base is not a transition', () => {
    const c = call(run('h'), run('b'), {
      baseResults: [],
      headResults: [res('new', 'new', 'fail'), res('err', 'err', 'error')],
    })!;
    // a case that only exists in head cannot have regressed or errored "since" base
    expect(c.regressed).toEqual([]);
    expect(c.errored).toEqual([]);
  });

  it('without-arm results are ignored', () => {
    const c = call(run('h'), run('b'), {
      baseResults: [res('c1', 'one', 'pass', 'with'), res('c1', 'one', 'fail', 'without')],
      headResults: [res('c1', 'one', 'pass', 'with'), res('c1', 'one', 'error', 'without')],
    })!;
    // only the with arm counts, and it did not change
    expect(c.regressed).toEqual([]);
    expect(c.errored).toEqual([]);
  });
});

describe('pickCalloutRuns', () => {
  it('failed / subset / running ignored', () => {
    const ok = run('ok');
    // failed head -> nothing to describe
    expect(pickCalloutRuns({ latestFull: run('f', { status: 'failed' }), previousComparable: ok, previousFull: ok }).head).toBeNull();
    // subset head -> nothing
    expect(pickCalloutRuns({ latestFull: run('s', { scope: 'subset' }), previousComparable: ok, previousFull: ok }).head).toBeNull();
    // running / queued runs are never head or base
    expect(pickCalloutRuns({ latestFull: run('r', { status: 'running' }), previousComparable: null, previousFull: null }).head).toBeNull();
    // ineligible base and previousFull are dropped; partial is allowed
    const p = pickCalloutRuns({
      latestFull: run('h', { status: 'partial' }),
      previousComparable: run('x', { status: 'failed' }),
      previousFull: run('y', { scope: 'subset' }),
      active: run('q', { status: 'running' }),
    });
    expect(p.head?.id).toBe('h');
    expect(p.base).toBeNull();
    expect(p.previousFull).toBeNull();
  });
});

describe('purity', () => {
  it('deterministic: same input gives the same output and does not mutate it', () => {
    const input = {
      head: run('h', {}, { recall: 0.3 }),
      base: run('b', {}, { recall: 0.6 }),
      previousFull: null,
      headConfig: config({ model: 'a' }),
      baseConfig: config({ model: 'b' }),
      headResults: [res('z', 'z', 'fail'), res('y', 'y', 'fail')],
      baseResults: [res('z', 'z', 'pass'), res('y', 'y', 'pass')],
    };
    const frozen = JSON.stringify(input);
    // two calls are deep-equal, input is untouched
    expect(buildCallout(input)).toEqual(buildCallout(input));
    expect(JSON.stringify(input)).toBe(frozen);
  });

  it('callout.ts imports no container/adapters/llm', () => {
    const src = readFileSync(path.resolve(__dirname, '../src/modules/eval/callout.ts'), 'utf8');
    const imports = [...src.matchAll(/^import[^;]*from\s+'([^']+)'/gms)].map((m) => m[1]);
    // only the shared contracts and the pure scoring module are allowed
    expect(imports.sort()).toEqual(['./scoring.js', '@devdigest/shared/contracts/eval-pipeline.js']);
    const code = src.replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/container|adapters|llm/i);
  });
});
