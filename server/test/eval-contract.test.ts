import { describe, it, expect } from 'vitest';
import {
  EvalRunDetail,
  EvalRunCreateInput,
  EvalExpectation,
  EvalCaseSaveInput,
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
});
