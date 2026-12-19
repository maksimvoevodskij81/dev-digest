import { describe, it, expect } from 'vitest';
import type {
  EvalExecutionResult,
  EvalFrozenConfig,
  EvalMetrics,
  EvalRunSummary,
} from '@devdigest/shared/contracts/eval-pipeline.js';
import {
  buildAlerts,
  buildCompare,
  buildOverview,
  buildTrend,
  caseLastResult,
  toBatch,
  configEqualsCurrent,
  freezeCases,
  freezeConfig,
  promptVersionLabel,
  toCaseDetail,
  toRunDetail,
  toRunSummary,
  type CompareRun,
  costPartial,
  isEffectiveRoute,
} from '../src/modules/eval/helpers.js';

const metrics = (o: Partial<EvalMetrics> = {}): EvalMetrics => ({
  recall: 0.8,
  precision: 0.8,
  grounding_pass_rate: 0.9,
  invalid_citations: 0,
  citations_total: 10,
  tp: 4,
  fp: 1,
  missed: 1,
  unlabeled: 0,
  cases_passed: 3,
  cases_total: 4,
  ...o,
});

const summary = (o: Partial<EvalRunSummary> = {}): EvalRunSummary => ({
  id: 'r1',
  owner_kind: 'agent',
  owner_id: 'a1',
  owner_name: 'Agent',
  status: 'done',
  scope: 'full',
  trials: 1,
  dataset_version: 1,
  case_ids: ['c1', 'c2'],
  prompt_version_label: 'v1',
  model: 'm',
  provider: 'openrouter',
  metrics: metrics(),
  cost_usd: 0.1,
  duration_ms: 1000,
  started_at: '2026-12-01T10:00:00.000Z',
  finished_at: '2026-12-01T10:01:00.000Z',
  error: null,
  ...o,
});

const config = (o: Partial<EvalFrozenConfig> = {}): EvalFrozenConfig => ({
  agent_id: 'a1',
  agent_version: 1,
  provider: 'openrouter',
  model: 'm',
  system_prompt: 'prompt A',
  strategy: 'single-pass',
  skills: [],
  skill_under_test: null,
  ...o,
});

const result = (caseId: string, name: string, o: Partial<EvalExecutionResult> = {}): EvalExecutionResult => ({
  case_id: caseId,
  case_name: name,
  trial: 1,
  findings: [],
  expectations: [],
  dropped: 0,
  recall: null,
  precision: null,
  grounding_pass_rate: null,
  pass: true,
  cost_usd: null,
  duration_ms: 1,
  error: null,
  ...o,
});

const run = (s: Partial<EvalRunSummary>, c: Partial<EvalFrozenConfig>, results: EvalExecutionResult[]): CompareRun => ({
  summary: summary(s),
  config: config(c),
  results,
});

describe('promptVersionLabel', () => {
  it('skill label "skill v3"', () => {
    // Expected: a skill run shows "skill v<N>", an agent run shows "v<N>" (AC-61).
    expect(promptVersionLabel('skill', 3)).toBe('skill v3');
    expect(promptVersionLabel('agent', 3)).toBe('v3');
  });
});

describe('buildCompare', () => {
  it('compare orders older -> newer', () => {
    // Expected: arguments given newer first still produce base = older run, head = newer run.
    const older = run({ id: 'old', started_at: '2026-12-01T10:00:00.000Z', metrics: metrics({ recall: 0.5 }) }, {}, []);
    const newer = run({ id: 'new', started_at: '2026-12-02T10:00:00.000Z', metrics: metrics({ recall: 0.75 }) }, {}, []);
    const c = buildCompare(newer, older);
    expect(c.base.id).toBe('old');
    expect(c.head.id).toBe('new');
    // Expected: delta = head - base.
    expect(c.deltas.recall).toBeCloseTo(0.25);
  });

  it('different dataset version -> same_case_set false', () => {
    // Expected: same case ids but another dataset version is not a fair comparison (AC-46).
    const a = run({ id: 'a', dataset_version: 1 }, {}, []);
    const b = run({ id: 'b', dataset_version: 2, started_at: '2026-12-02T10:00:00.000Z' }, {}, []);
    expect(buildCompare(a, b).same_case_set).toBe(false);
    // Expected: same version and same ids -> true; same version but other ids -> false.
    const same = run({ id: 'c', started_at: '2026-12-02T10:00:00.000Z' }, {}, []);
    expect(buildCompare(a, same).same_case_set).toBe(true);
    const otherIds = run({ id: 'd', case_ids: ['c1', 'c3'], started_at: '2026-12-02T10:00:00.000Z' }, {}, []);
    expect(buildCompare(a, otherIds).same_case_set).toBe(false);
  });

  it('case change uses error > fail > pass', () => {
    // Expected: trial 1 passes, trial 2 errors -> case outcome is "error", not "pass".
    const base = run({ id: 'a' }, {}, [result('c1', 'one'), result('c2', 'two'), result('c3', 'gone')]);
    const head = run({ id: 'b', started_at: '2026-12-02T10:00:00.000Z' }, {}, [
      result('c1', 'one', { trial: 1 }),
      result('c1', 'one', { trial: 2, pass: false, error: 'timeout' }),
      result('c2', 'two', { pass: false }),
      result('c4', 'added'),
    ]);
    const changes = buildCompare(base, head).case_changes;
    // Expected: sorted by name; added/removed reported as absent; unchanged cases omitted.
    expect(changes).toEqual([
      { case_id: 'c4', case_name: 'added', base: 'absent', head: 'pass' },
      { case_id: 'c3', case_name: 'gone', base: 'pass', head: 'absent' },
      { case_id: 'c1', case_name: 'one', base: 'pass', head: 'error' },
      { case_id: 'c2', case_name: 'two', base: 'pass', head: 'fail' },
    ]);
  });

  it('config changes list model, skill versions and skill body edits', () => {
    const sk = (version: number, body: string) => ({ skill_id: 's1', name: 'sec', version, body });
    const base = run({ id: 'a' }, { model: 'm1', skills: [sk(1, 'x')] }, []);
    const head = run({ id: 'b', started_at: '2026-12-02T10:00:00.000Z' }, { model: 'm2', skills: [sk(2, 'y')] }, []);
    // Expected: model change and skill version change are listed.
    expect(buildCompare(base, head).config_changes).toEqual([
      { field: 'model', base: 'm1', head: 'm2' },
      { field: 'skill sec', base: 'v1', head: 'v2' },
    ]);
    // Expected: same skill version but another body is still reported.
    const edited = run({ id: 'c', started_at: '2026-12-02T10:00:00.000Z' }, { skills: [sk(1, 'z')] }, []);
    const same = run({ id: 'd' }, { skills: [sk(1, 'x')] }, []);
    expect(buildCompare(same, edited).config_changes).toEqual([
      { field: 'skill sec', base: 'v1', head: 'v1 (body differs)' },
    ]);
  });

  it('prompts: agent uses system prompt, skill run uses the skill body (AC-61)', () => {
    const a = run({ id: 'a' }, { system_prompt: 'old' }, []);
    const b = run({ id: 'b', started_at: '2026-12-02T10:00:00.000Z' }, { system_prompt: 'new' }, []);
    // Expected: frozen system prompts of the two runs.
    const c = buildCompare(a, b);
    expect([c.prompt_base, c.prompt_head]).toEqual(['old', 'new']);
    const skill = (v: number, body: string) =>
      run(
        { id: `s${v}`, owner_kind: 'skill', started_at: `2026-12-0${v}T10:00:00.000Z` },
        { skills: [{ skill_id: 's1', name: 'sec', version: v, body }], skill_under_test: { skill_id: 's1', version: v } },
        [],
      );
    // Expected: skill bodies, not the host agent prompt.
    const cs = buildCompare(skill(1, 'body1'), skill(2, 'body2'));
    expect([cs.prompt_base, cs.prompt_head]).toEqual(['body1', 'body2']);
  });

  it('delta is null when a side is null', () => {
    const a = run({ id: 'a', cost_usd: null }, {}, []);
    const b = run({ id: 'b', started_at: '2026-12-02T10:00:00.000Z' }, {}, []);
    // Expected: unknown cost on one side -> null delta, not 0.
    expect(buildCompare(a, b).deltas.cost_usd).toBeNull();
  });
});

describe('alerts and overview', () => {
  const pair = (drop: number) => ({
    latest: summary({ id: 'l', metrics: metrics({ recall: 0.9 - drop }) }),
    previous: summary({ id: 'p', metrics: metrics({ recall: 0.9 }) }),
  });

  it('alert at 0.02, none at 0.019', () => {
    // Expected: a drop of exactly 0.02 raises an alert naming the metric and the prompt version.
    const at = pair(0.02);
    expect(buildAlerts(at.latest, at.previous)).toEqual([
      { metric: 'recall', drop: expect.closeTo(0.02, 9), prompt_version_label: 'v1' },
    ]);
    // Expected: 0.019 is below the threshold.
    const below = pair(0.019);
    expect(buildAlerts(below.latest, below.previous)).toEqual([]);
  });

  it('no alert for another dataset version, a missing run or a null metric', () => {
    const { latest, previous } = pair(0.3);
    // Expected: different dataset versions are not comparable (AC-52).
    expect(buildAlerts({ ...latest, dataset_version: 2 }, previous)).toEqual([]);
    expect(buildAlerts(latest, null)).toEqual([]);
    expect(buildAlerts({ ...latest, metrics: metrics({ recall: null, precision: 0.8 }) }, previous)).toEqual([]);
  });

  it('overview carries deltas, alerts, active run and lists', () => {
    const { latest, previous } = pair(0.1);
    const active = summary({ id: 'act', status: 'running' });
    const o = buildOverview({
      owner: { kind: 'agent', id: 'a1', name: 'Agent' },
      casesTotal: 5,
      casesActive: 4,
      datasetVersion: 1,
      latestFull: latest,
      previousComparable: previous,
      trend: [],
      history: [latest, previous],
      active,
    });
    // Expected: delta = latest - previous; one alert; the active run is passed through.
    expect(o.deltas.recall).toBeCloseTo(-0.1);
    expect(o.deltas.precision).toBeCloseTo(0);
    expect(o.alerts).toHaveLength(1);
    expect(o.active_run?.id).toBe('act');
    expect(o.history).toHaveLength(2);
    // Expected: without a previous run all deltas are null.
    const none = buildOverview({
      owner: { kind: 'agent', id: 'a1', name: 'Agent' },
      casesTotal: 0,
      casesActive: 0,
      datasetVersion: 0,
      latestFull: latest,
      previousComparable: null,
      trend: [],
      history: [],
      active: null,
    });
    expect(none.deltas).toEqual({ recall: null, precision: null, grounding_pass_rate: null });
  });
});

describe('buildTrend', () => {
  it('maps rows oldest first with pass_rate and citation_accuracy', () => {
    const row = (id: string, day: number, m: Partial<EvalMetrics>) => ({
      id,
      startedAt: new Date(`2026-12-0${day}T10:00:00.000Z`),
      datasetVersion: 2,
      promptVersionLabel: 'v2',
      model: 'm',
      metrics: metrics(m),
    });
    const t = buildTrend([row('b', 2, { cases_passed: 1, cases_total: 4 }), row('a', 1, { cases_total: 0, cases_passed: 0 })]);
    // Expected: ordered by start time; pass_rate 0 when there are no cases; grounding mirrored to citation_accuracy.
    expect(t.map((p) => p.run_id)).toEqual(['a', 'b']);
    expect(t[0]!.pass_rate).toBe(0);
    expect(t[1]!.pass_rate).toBe(0.25);
    expect(t[1]!.citation_accuracy).toBe(0.9);
    expect(t[1]).toMatchObject({ dataset_version: 2, trials: 1, cost_usd: null });
  });
});

describe('configEqualsCurrent', () => {
  const frozen = config();
  const cur = { kind: 'agent' as const, provider: 'openrouter', model: 'm', system_prompt: 'prompt A', strategy: 'single-pass' };

  it('configEqualsCurrent: agent compares provider, model, prompt, strategy', () => {
    // Expected: identical -> true; any one field different -> false (AC-48).
    expect(configEqualsCurrent(frozen, cur)).toBe(true);
    expect(configEqualsCurrent(frozen, { ...cur, system_prompt: 'B' })).toBe(false);
    expect(configEqualsCurrent(frozen, { ...cur, model: 'x' })).toBe(false);
    expect(configEqualsCurrent(frozen, { ...cur, strategy: 'auto' })).toBe(false);
    expect(configEqualsCurrent(frozen, { ...cur, provider: 'openai' })).toBe(false);
  });

  it('configEqualsCurrent: skill compares the skill version', () => {
    const f = config({ skill_under_test: { skill_id: 's1', version: 3 } });
    // Expected: same skill + version -> true; other version, other skill or no skill -> false.
    expect(configEqualsCurrent(f, { kind: 'skill', skill_id: 's1', version: 3 })).toBe(true);
    expect(configEqualsCurrent(f, { kind: 'skill', skill_id: 's1', version: 4 })).toBe(false);
    expect(configEqualsCurrent(f, { kind: 'skill', skill_id: 's2', version: 3 })).toBe(false);
    expect(configEqualsCurrent(frozen, { kind: 'skill', skill_id: 's1', version: 3 })).toBe(false);
  });
});

describe('freeze', () => {
  it('freezeConfig copies agent config and linked skills with bodies (AC-25)', () => {
    const f = freezeConfig({
      agent: { id: 'a1', provider: 'openai', model: 'gpt', systemPrompt: 'P', strategy: 'auto', version: 7 },
      linkedSkills: [{ skill: { id: 's1', name: 'sec', version: 2, body: 'B' } }],
      skill: { id: 's1', version: 2 },
    });
    // Expected: every field of the frozen shape is filled from the inputs.
    expect(f).toEqual({
      agent_id: 'a1',
      agent_version: 7,
      provider: 'openai',
      model: 'gpt',
      system_prompt: 'P',
      strategy: 'auto',
      skills: [{ skill_id: 's1', name: 'sec', version: 2, body: 'B' }],
      skill_under_test: { skill_id: 's1', version: 2 },
    });
  });

  it('freezeCases keeps full case content and tolerates empty jsonb', () => {
    const out = freezeCases([
      {
        id: 'c1',
        name: 'n',
        inputDiff: 'D',
        inputMeta: { title: 'T', body: 'B' },
        expectedOutput: { expectations: [], strict: true },
      },
      { id: 'c2', name: 'm', inputDiff: null, inputMeta: null, expectedOutput: null },
    ]);
    // Expected: strict flag and PR meta kept; missing data becomes empty values.
    expect(out[0]).toMatchObject({ diff: 'D', pr_meta: { title: 'T', body: 'B' }, expected: { strict: true } });
    expect(out[1]).toMatchObject({ diff: '', pr_meta: { title: '', body: '' }, expected: { expectations: [], strict: false } });
  });
});

describe('row mappers', () => {
  const row = {
    id: 'r1',
    ownerKind: 'agent' as const,
    ownerId: 'a1',
    ownerName: null,
    status: 'done' as const,
    scope: 'subset',
    trials: 2,
    datasetVersion: 3,
    caseIds: ['c1', 5],
    model: null,
    provider: null,
    promptVersionLabel: null,
    metrics: null,
    costUsd: null,
    durationMs: null,
    startedAt: new Date('2026-12-01T10:00:00.000Z'),
    finishedAt: null,
    error: null,
  };

  it('toRunSummary fills defaults for null jsonb and denormalised columns', () => {
    const s = toRunSummary(row);
    // Expected: null metrics -> zero metrics; non-string case ids dropped; dates as ISO.
    expect(s.metrics.cases_total).toBe(0);
    expect(s.metrics.recall).toBeNull();
    expect(s.case_ids).toEqual(['c1']);
    expect(s).toMatchObject({ scope: 'subset', model: '', owner_name: '', started_at: '2026-12-01T10:00:00.000Z', finished_at: null });
  });

  it('toRunDetail orders results by case name then trial and counts dropped', () => {
    const r = (caseName: string, trial: number, dropped: unknown) => ({
      caseId: caseName,
      caseName,
      trial,
      findings: null,
      expectations: null,
      dropped,
      recall: null,
      precision: null,
      groundingPassRate: null,
      pass: null,
      costUsd: null,
      durationMs: null,
      error: null,
    });
    const d = toRunDetail({ ...row, config: config() }, [r('b', 1, 2), r('a', 2, [1, 2, 3]), r('a', 1, undefined)]);
    // Expected: a/1, a/2, b/1; dropped from a number or an array length; null pass -> false.
    expect(d.results.map((x) => `${x.case_name}/${x.trial}`)).toEqual(['a/1', 'a/2', 'b/1']);
    expect(d.results.map((x) => x.dropped)).toEqual([0, 3, 2]);
    expect(d.results[0]!.pass).toBe(false);
    expect(d.config.agent_id).toBe('a1');
  });

  it('toCaseDetail maps a row and falls back on malformed jsonb', () => {
    const c = toCaseDetail(
      {
        id: 'c1',
        ownerKind: 'agent',
        ownerId: 'a1',
        name: 'n',
        status: 'draft',
        inputDiff: null,
        inputFiles: null,
        inputMeta: { title: 'T', body: 'B' },
        expectedOutput: 'bad',
        notes: null,
        source: null,
        createdAt: new Date('2026-12-01T10:00:00.000Z'),
        updatedAt: new Date('2026-12-02T10:00:00.000Z'),
      },
      null,
    );
    // Expected: manual source with edited false, empty expectations, meta read, diff "".
    expect(c).toMatchObject({
      input_diff: '',
      pr_meta: { title: 'T', body: 'B' },
      expected: { expectations: [], strict: false },
      source: { kind: 'manual', edited: false, finding_id: null },
      last_result: null,
      status: 'draft',
    });
  });
});

describe('caseLastResult', () => {
  const expected = {
    strict: false,
    expectations: [
      { id: 'e1', kind: 'must_find' as const, file: 'a', start_line: 1, end_line: 2, severity: null, category: null, note: null },
      { id: 'e2', kind: 'must_not_flag' as const, file: 'a', start_line: 5, end_line: 6, severity: null, category: null, note: null },
    ],
  };
  const t = (trial: number, outcome: 'pass' | 'fail' | 'error', extra: object = {}) => ({
    runId: 'r1',
    runStartedAt: new Date('2026-12-01T10:00:00.000Z'),
    trial,
    outcome,
    pass: outcome === 'pass',
    ...extra,
  });

  it('returns null when the case never ran', () => {
    // Expected: no rows -> never run.
    expect(caseLastResult([], expected)).toBeNull();
  });

  it('uses caseOutcome across trials and counts must_find expectations', () => {
    // Expected: pass + error trials -> not passed, error text kept, 1 must_find expected.
    const r = caseLastResult([t(2, 'error', { error: 'timeout' }), t(1, 'pass', { gotFindings: 3 })], expected);
    expect(r).toEqual({
      run_id: 'r1',
      ran_at: '2026-12-01T10:00:00.000Z',
      pass: false,
      expected_must_find: 1,
      got_findings: 3,
      error: 'timeout',
    });
    // Expected: all trials pass -> pass, no error.
    expect(caseLastResult([t(1, 'pass'), t(2, 'pass')], expected)).toMatchObject({ pass: true, error: null });
    // Expected: a fail trial -> not passed, no error.
    expect(caseLastResult([t(1, 'pass'), t(2, 'fail')], expected)).toMatchObject({ pass: false, error: null });
  });
});

describe('parity mappers', () => {
  const base = {
    id: 'r1',
    ownerKind: 'agent' as const,
    ownerId: 'a1',
    ownerName: null,
    status: 'done' as const,
    scope: 'full',
    trials: 1,
    datasetVersion: 1,
    caseIds: ['c1'],
    model: null,
    provider: null,
    promptVersionLabel: null,
    metrics: null,
    costUsd: null,
    durationMs: null,
    startedAt: new Date('2026-12-01T10:00:00.000Z'),
    finishedAt: null,
    error: null,
  };
  const resRow = (caseId: string, arm: 'with' | 'without' | null, pass: boolean) => ({
    caseId,
    caseName: caseId,
    trial: 1,
    findings: [],
    expectations: [],
    dropped: 0,
    recall: null,
    precision: null,
    groundingPassRate: null,
    pass,
    costUsd: null,
    durationMs: 1,
    error: null,
    arm,
  });

  it('legacy row -> arms 1, pairing null, case_effects []', () => {
    const d = toRunDetail({ ...base, config: config() }, [resRow('c1', null, true)]);
    // Expected: no new columns -> single arm, no pairing, no estimate, no host, no effects.
    expect(d).toMatchObject({
      arms: 1,
      batch_id: null,
      estimate: null,
      host_agent: null,
      skill_disabled_at_start: false,
      pairing: null,
      case_effects: [],
    });
    expect(d.results[0]!.arm).toBeNull();
  });

  it('paired -> case_effects', () => {
    const d = toRunDetail(
      { ...base, ownerKind: 'skill', arms: 2, estimatedCostUsd: 0.5, estimatedDurationMs: null, config: config() },
      [resRow('c1', 'with', true), resRow('c1', 'without', false)],
    );
    // Expected: arms 2, quote kept, the case counted as helped.
    expect(d.arms).toBe(2);
    expect(d.estimate).toEqual({ cost_usd: 0.5, duration_ms: null });
    expect(d.case_effects).toEqual([
      { case_id: 'c1', case_name: 'c1', with: 'pass', without: 'fail', effect: 'helped' },
    ]);
  });

  it('deleted host -> name null', () => {
    const s = toRunSummary({ ...base, ownerKind: 'skill', hostAgent: { id: 'h1', name: null } });
    // Expected: id kept, name null; an agent run (id null) has no host.
    expect(s.host_agent).toEqual({ id: 'h1', name: null });
    expect(toRunSummary({ ...base, hostAgent: { id: null, name: null } }).host_agent).toBeNull();
  });

  it('paired compare ignores without in case_changes, fills skill', () => {
    const skillCfg = { agent_id: 'h1' };
    const a = run({ id: 'r1', owner_kind: 'skill', arms: 2 }, skillCfg, [
      result('c1', 'c1', { arm: 'with', pass: true }),
      result('c1', 'c1', { arm: 'without', pass: false }),
    ]);
    const b = run({ id: 'r2', owner_kind: 'skill', arms: 2, started_at: '2026-12-02T10:00:00.000Z' }, skillCfg, [
      result('c1', 'c1', { arm: 'with', pass: true }),
      result('c1', 'c1', { arm: 'without', pass: true }),
    ]);
    const c = buildCompare(a, b);
    // Expected: with arm passes in both -> no case change; skill section shows the effect move.
    expect(c.case_changes).toEqual([]);
    expect(c.skill).not.toBeNull();
    expect(c.skill!.host_differs).toBe(false);
  });

  it('agent compare -> skill null', () => {
    const c = buildCompare(run({ id: 'r1' }, {}, []), run({ id: 'r2', started_at: '2026-12-02T10:00:00.000Z' }, {}, []));
    // Expected: agent owners never get a skill section.
    expect(c.skill).toBeNull();
  });

  it('toBatch keeps skipped/error items and orders by position', () => {
    const item = (position: number, outcome: 'queued' | 'skipped' | 'error', o: object = {}) => ({
      position,
      ownerKind: 'agent' as const,
      ownerId: `o${position}`,
      ownerName: `n${position}`,
      hostAgentId: null,
      hostAgentName: null,
      outcome,
      reason: null,
      message: null,
      runId: null,
      executions: 0,
      estimatedCostUsd: null,
      estimatedDurationMs: null,
      ...o,
    });
    const b = toBatch(
      {
        id: 'b1',
        status: 'active',
        maxExecutions: 500,
        totalExecutions: 3,
        createdAt: new Date('2026-12-01T10:00:00.000Z'),
        finishedAt: null,
      },
      [
        item(2, 'error', { reason: 'no_host_agent', message: 'm' }),
        item(0, 'queued', { runId: 'r1', estimatedCostUsd: 0.1 }),
        item(1, 'skipped', { reason: 'no_cases' }),
      ],
      [{ ...base, id: 'r1' }],
    );
    // Expected: all 3 items in position order, active flag, run summary mapped, empty quote -> null.
    expect(b.items.map((i) => i.outcome)).toEqual(['queued', 'skipped', 'error']);
    expect(b.items[0]!.estimate).toEqual({ cost_usd: 0.1, duration_ms: null });
    expect(b.items[1]!.estimate).toBeNull();
    expect(b.active).toBe(true);
    expect(b.runs[0]!.id).toBe('r1');
  });
});

describe('costPartial (lower bound when some executions reported no cost)', () => {
  const base = { status: 'partial' as const, costUsd: null };

  it('a finished run with unknown cost returns the reported part and the unknown count', () => {
    // postgres returns the count as a string in some drivers: it is normalised to a number
    expect(costPartial({ ...base, costKnownUsd: 0.0022, costUnknownExecutions: '2' })).toEqual({
      known_usd: 0.0022,
      unknown_executions: 2,
    });
  });

  it('a known full cost, a running run, or no reported cost at all gives null', () => {
    // full cost known: cost_usd already says everything
    expect(costPartial({ ...base, costUsd: 0.003, costKnownUsd: 0.003, costUnknownExecutions: 0 })).toBeNull();
    // still running: the sum is not final yet
    expect(costPartial({ ...base, status: 'running', costKnownUsd: 0.001, costUnknownExecutions: 1 })).toBeNull();
    // every execution lacks a cost: there is no lower bound to show
    expect(costPartial({ ...base, costKnownUsd: null, costUnknownExecutions: 3 })).toBeNull();
    // nothing unknown (e.g. a failed run with no executions): null
    expect(costPartial({ ...base, status: 'failed', costKnownUsd: null, costUnknownExecutions: 0 })).toBeNull();
  });
});

describe('isEffectiveRoute (per-owner routing)', () => {
  it('is true only for a work route or an enforced personal route', () => {
    // expected: a work route changes what runs
    expect(isEffectiveRoute({ profile: 'work' })).toBe(true);
    // expected: an enforced personal route (work_owners set) changes what runs
    expect(isEffectiveRoute({ profile: 'personal', enforced: true })).toBe(true);
    // expected: with work_owners empty the configured host runs as before
    expect(isEffectiveRoute({ profile: 'personal', enforced: false })).toBe(false);
    // expected: no route (plain provider) keeps the old behaviour
    expect(isEffectiveRoute(undefined)).toBe(false);
  });
});
