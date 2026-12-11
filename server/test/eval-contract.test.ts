import { describe, it, expect } from 'vitest';
import {
  EvalRunDetail,
  EvalRunCreateInput,
  EvalExpectation,
  EvalCaseSaveInput,
  EvalRunSummary,
  EvalRunAllInput,
  EvalRunEstimate,
  EvalBatch,
} from '@devdigest/shared/contracts/eval-pipeline.js';

const UUID = '11111111-1111-4111-8111-111111111111';

const metrics = {
  recall: 1, precision: 0.5, grounding_pass_rate: null, invalid_citations: 0, citations_total: 0,
  tp: 1, fp: 1, missed: 0, unlabeled: 0, cases_passed: 1, cases_total: 1,
};

const detail = {
  id: UUID, owner_kind: 'agent', owner_id: UUID, owner_name: 'Bug hunter', status: 'done',
  scope: 'full', trials: 1, dataset_version: 3, case_ids: [UUID], prompt_version_label: 'v2',
  model: 'gpt-x', provider: 'openai', metrics, cost_usd: null, duration_ms: 1200,
  started_at: '2026-12-09T10:00:00.000Z', finished_at: '2026-12-09T10:00:01.000Z', error: null,
  config: {
    agent_id: UUID, agent_version: 2, provider: 'openai', model: 'gpt-x', system_prompt: 'p',
    strategy: 'single-pass', skills: [{ skill_id: UUID, name: 's', version: 1, body: 'b' }],
    skill_under_test: null,
  },
  results: [
    {
      case_id: UUID, case_name: 'c1', trial: 1,
      findings: [{
        file: 'a.ts', start_line: 1, end_line: 2, severity: 'WARNING', category: 'bug',
        title: 't', matched: ['e1'], label: 'tp',
      }],
      expectations: [{ id: 'e1', kind: 'must_find', hit: true }],
      dropped: 0, recall: 1, precision: 1, grounding_pass_rate: null, pass: true,
      cost_usd: null, duration_ms: 10, error: null,
    },
  ],
};

describe('eval-pipeline contract', () => {
  it('parses a valid EvalRunDetail', () => {
    // Expect: a full run detail with null cost and null grounding passes.
    expect(EvalRunDetail.safeParse(detail).success).toBe(true);
  });

  it('rejects trials above 5 (run create and summary)', () => {
    // Expect: trials 6 is out of range, 5 is accepted.
    expect(EvalRunCreateInput.safeParse({ trials: 6 }).success).toBe(false);
    expect(EvalRunCreateInput.safeParse({ trials: 5 }).success).toBe(true);
    expect(EvalRunDetail.safeParse({ ...detail, trials: 6 }).success).toBe(false);
  });

  it('rejects start_line 0', () => {
    // Expect: lines are 1-based.
    const exp = { id: 'e1', kind: 'must_find', file: 'a.ts', start_line: 1, end_line: 2, severity: null, category: null, note: null };
    expect(EvalExpectation.safeParse(exp).success).toBe(true);
    expect(EvalExpectation.safeParse({ ...exp, start_line: 0 }).success).toBe(false);
  });

  it('rejects a 200 001-char diff and accepts 200 000', () => {
    // Expect: the diff limit is inclusive at 200 000.
    const base = { name: 'n', pr_meta: { title: 't', body: '' }, expected: { expectations: [], strict: false }, notes: null };
    expect(EvalCaseSaveInput.safeParse({ ...base, diff: 'x'.repeat(200_000) }).success).toBe(true);
    expect(EvalCaseSaveInput.safeParse({ ...base, diff: 'x'.repeat(200_001) }).success).toBe(false);
  });

  it('EvalRunAllInput rejects {} and {confirm:false}', () => {
    // Expect: only the literal confirm:true is accepted.
    expect(EvalRunAllInput.safeParse({}).success).toBe(false);
    expect(EvalRunAllInput.safeParse({ confirm: false }).success).toBe(false);
    expect(EvalRunAllInput.safeParse({ confirm: true }).success).toBe(true);
  });

  it('EvalRunSummary parses an old payload without the new fields', () => {
    // Expect: the parity fields are optional, so a pre-parity summary stays valid.
    const { config: _c, results: _r, ...summary } = detail;
    expect(EvalRunSummary.safeParse(summary).success).toBe(true);
  });

  const estimate = {
    owner_kind: 'skill', owner_id: UUID, host_agent_id: null, provider: null, model: null,
    cases: 4, trials: 1, arms: 2, executions: 8,
    per_execution: { cost_usd: null, duration_ms: null }, cost_usd: null, duration_ms: null,
    basis: { source: 'none', runs_used: 0 },
    blocking: { reason: 'no_host_agent', active_run_id: null }, notices: [],
  };

  it('EvalRunEstimate accepts provider/model null with no_host_agent', () => {
    // Expect: null provider/model is valid only with that blocking reason (SA-1).
    expect(EvalRunEstimate.safeParse(estimate).success).toBe(true);
    expect(EvalRunEstimate.safeParse({ ...estimate, blocking: null }).success).toBe(false);
    expect(
      EvalRunEstimate.safeParse({ ...estimate, blocking: { reason: 'run_active', active_run_id: UUID } }).success,
    ).toBe(false);
  });

  it('EvalBatch parses a fixture with skipped and error items', () => {
    // Expect: queued, skipped and error items all fit the per-owner row shape (SA-3).
    const item = {
      owner_kind: 'agent', owner_id: UUID, owner_name: 'A', host_agent: null, outcome: 'queued',
      reason: null, message: null, run_id: UUID, executions: 4,
      estimate: { cost_usd: 0.1, duration_ms: 1000 },
    };
    const batch = {
      batch_id: UUID, status: 'interrupted', active: false, started_at: '2026-12-10T10:00:00.000Z',
      finished_at: null, max_executions: 500, total_executions: 4, runs: [],
      items: [
        item,
        { ...item, outcome: 'skipped', reason: 'run_active', run_id: null, executions: 0, estimate: null },
        { ...item, owner_kind: 'skill', host_agent: { id: UUID, name: null }, outcome: 'error',
          message: 'boom', run_id: null, executions: 0, estimate: null },
      ],
    };
    expect(EvalBatch.safeParse(batch).success).toBe(true);
  });

  it('estimate.executions 0 rejected', () => {
    // Expect: a quoted estimate needs at least one execution (SA-2).
    const q = { cost_usd: null, duration_ms: null };
    expect(EvalRunCreateInput.safeParse({ estimate: { ...q, executions: 0 } }).success).toBe(false);
    expect(EvalRunCreateInput.safeParse({ estimate: { ...q, executions: 1 } }).success).toBe(true);
  });
});
