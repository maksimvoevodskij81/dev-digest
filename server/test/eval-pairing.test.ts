import { describe, expect, it } from 'vitest';
import type { ChatMessage, LLMProvider, StructuredRequest } from '@devdigest/shared';
import type { EvalFrozenConfig } from '@devdigest/shared/contracts/eval-pipeline.js';
import { runExecution } from '../src/modules/eval/executor.js';
import type { FrozenCase } from '../src/modules/eval/helpers.js';
import {
  armConfig,
  armOutcome,
  buildPairing,
  buildSkillCompare,
  caseEffect,
  caseEffectsFromResults,
  type PairedExecution,
} from '../src/modules/eval/pairing.js';
import { scoreExecution } from '../src/modules/eval/scoring.js';

/** Pure pairing: arms, effects, lift, skill compare. The LLM is a recording fake at the port. */

const mf = { id: 'e1', kind: 'must_find' as const, file: 'a.ts', start_line: 2, end_line: 2, severity: null, category: null, note: null };
const expected = { expectations: [mf], strict: false };
const hit = [{ file: 'a.ts', start_line: 2, end_line: 2, severity: 'warning', category: 'x', title: 't' }];

/** Execution that passes (finds the must_find) or fails (finds nothing) or errors. */
function ex(
  case_id: string,
  arm: 'with' | 'without',
  kind: 'pass' | 'fail' | 'error',
  cost: number | null = 0.01,
): PairedExecution {
  const score =
    kind === 'error'
      ? scoreExecution({ expected, findings: [], dropped: 0, error: 'boom' })
      : scoreExecution({ expected, findings: kind === 'pass' ? hit : [], dropped: 0 });
  return { case_id, case_name: `n-${case_id}`, arm, score, cost_usd: cost };
}

describe('armConfig / arm prompts', () => {
  const config: EvalFrozenConfig = {
    agent_id: 'ag',
    agent_version: 1,
    provider: 'openrouter',
    model: 'm',
    system_prompt: 'SYS',
    strategy: 'single-pass',
    skills: [{ skill_id: 's1', name: 'sk', version: 2, body: 'SKILL-BODY-MARKER' }],
    skill_under_test: { skill_id: 's1', version: 2 },
  };
  const c: FrozenCase = {
    id: 'c1',
    name: 'c',
    diff: ['diff --git a/a.ts b/a.ts', '--- a/a.ts', '+++ b/a.ts', '@@ -1,2 +1,3 @@', ' x', '+y', ' z'].join('\n'),
    pr_meta: { title: 'T', body: 'B' },
    expected,
  };

  class Recorder implements LLMProvider {
    readonly id = 'openrouter' as const;
    prompts: ChatMessage[][] = [];
    async listModels() {
      return [];
    }
    async complete(): Promise<never> {
      throw new Error('unused');
    }
    async embed(): Promise<number[][]> {
      return [];
    }
    async completeStructured<T>(req: StructuredRequest<T>) {
      this.prompts.push(req.messages);
      const data = { verdict: 'comment', summary: 's', score: 50, findings: [] } as T;
      return { data, model: req.model, tokensIn: 1, tokensOut: 1, costUsd: 0.01, raw: '{}', attempts: 1 };
    }
  }

  it('captured prompts of both arms differ only by the skill block', async () => {
    const llm = new Recorder();
    await runExecution({ llm, config: armConfig(config, 'with'), case: c });
    await runExecution({ llm, config: armConfig(config, 'without'), case: c });
    const [withP, withoutP] = llm.prompts.map((m) => JSON.stringify(m));
    // Expected: only the with-arm carries the skill body.
    expect(withP).toContain('SKILL-BODY-MARKER');
    expect(withoutP).not.toContain('SKILL-BODY-MARKER');
    // Expected: removing the skill block from the with-arm prompt gives no other difference in size
    // terms - every other message (diff, PR meta, system prompt) is identical text.
    const flat = (p: ChatMessage[]) => p.map((m) => String(m.content));
    const a = flat(llm.prompts[0]!);
    const b = flat(llm.prompts[1]!);
    const differing = a.map((t, i) => [t, b[i]] as const).filter(([x, y]) => x !== y);
    expect(a.length).toBe(b.length);
    expect(differing.length).toBe(1);
    expect(differing[0]![0].replace(/\n*[^\n]*SKILL-BODY-MARKER[^\n]*/g, '').length).toBeGreaterThan(0);
    // Expected: frozen host fields are the same object values in both arms.
    expect(armConfig(config, 'without')).toEqual({ ...config, skills: [] });
    expect(armConfig(config, 'with')).toBe(config);
  });
});

describe('outcomes and effects', () => {
  it('arm outcome error > fail > pass', () => {
    // Expected: any error wins, then any fail, else pass.
    expect(armOutcome([{ pass: true }, { pass: false, error: 'x' }])).toBe('error');
    expect(armOutcome([{ pass: true }, { pass: false }])).toBe('fail');
    expect(armOutcome([{ pass: true }, { pass: true }])).toBe('pass');
  });

  it('5 effects', () => {
    // Expected: P-34 table.
    expect(caseEffect('pass', 'fail')).toBe('helped');
    expect(caseEffect('fail', 'pass')).toBe('hurt');
    expect(caseEffect('pass', 'pass')).toBe('no_effect_pass');
    expect(caseEffect('fail', 'fail')).toBe('no_effect_fail');
    expect(caseEffect('error', 'pass')).toBe('error');
    expect(caseEffect('pass', 'error')).toBe('error');
  });
});

describe('buildPairing', () => {
  it('recall lift +1.0 and counts', () => {
    const r = buildPairing([ex('a', 'with', 'pass'), ex('a', 'without', 'fail')]);
    // Expected: with recall 1, without recall 0, lift +1.
    expect(r.pairing.lift.recall).toBe(1);
    expect(r.pairing.lift.cases_passed).toBe(1);
    expect(r.pairing.effects.helped).toBe(1);
    expect(r.pairing.paired_cases).toBe(1);
    expect(r.case_effects).toEqual([
      { case_id: 'a', case_name: 'n-a', with: 'pass', without: 'fail', effect: 'helped' },
    ]);
  });

  it('one arm error -> effect error, excluded 1', () => {
    const r = buildPairing([
      ex('a', 'with', 'error'),
      ex('a', 'without', 'pass'),
      ex('b', 'with', 'pass'),
      ex('b', 'without', 'pass'),
    ]);
    // Expected: case a excluded from both arms' paired metrics.
    expect(r.pairing.effects.error).toBe(1);
    expect(r.pairing.excluded_cases).toBe(1);
    expect(r.pairing.paired_cases).toBe(1);
    expect(r.pairing.with.cases_total).toBe(1);
    expect(r.pairing.without.cases_total).toBe(1);
  });

  it('recall null in one arm -> lift null', () => {
    const noMust = { expectations: [], strict: false };
    const withSide = { ...ex('a', 'with', 'pass'), score: scoreExecution({ expected: noMust, findings: [], dropped: 0 }) };
    const withoutSide = ex('a', 'without', 'pass');
    const r = buildPairing([withSide, withoutSide]);
    // Expected: with recall null (no must_find), without 1 -> lift null, not 0.
    expect(r.pairing.with.recall).toBeNull();
    expect(r.pairing.lift.recall).toBeNull();
  });

  it('headline = with arm over all with executions', () => {
    const r = buildPairing([
      ex('a', 'with', 'error'),
      ex('a', 'without', 'pass'),
      ex('b', 'with', 'pass'),
      ex('b', 'without', 'fail'),
    ]);
    // Expected: headline keeps the errored case (counted as missed): recall 1/2, 2 cases.
    expect(r.headline.recall).toBe(0.5);
    expect(r.headline.cases_total).toBe(2);
    expect(r.headline.missed).toBe(1);
  });

  it('cost null propagation; arm costs; extra per case', () => {
    const ok = buildPairing([
      ex('a', 'with', 'pass', 0.03),
      ex('a', 'without', 'pass', 0.01),
      ex('b', 'with', 'pass', 0.03),
      ex('b', 'without', 'pass', 0.01),
    ]);
    // Expected: arm costs, total of both arms, extra = (0.06 - 0.02) / 2 cases.
    expect(ok.pairing.cost.with_usd).toBeCloseTo(0.06);
    expect(ok.pairing.cost.without_usd).toBeCloseTo(0.02);
    expect(ok.cost_usd).toBeCloseTo(0.08);
    expect(ok.pairing.cost.extra_per_case_usd).toBeCloseTo(0.02);

    const nul = buildPairing([ex('a', 'with', 'pass', null), ex('a', 'without', 'pass', 0.01)]);
    // Expected: a null cost makes the total, that arm and the extra null; the other arm stays known.
    expect(nul.cost_usd).toBeNull();
    expect(nul.pairing.cost.with_usd).toBeNull();
    expect(nul.pairing.cost.without_usd).toBeCloseTo(0.01);
    expect(nul.pairing.cost.extra_per_case_usd).toBeNull();
  });
});

describe('caseEffectsFromResults', () => {
  const res = (case_id: string, arm: 'with' | 'without' | null, pass: boolean, error: string | null = null) =>
    ({ case_id, case_name: `n-${case_id}`, arm, pass, error }) as never;

  it('folds stored results; ignores arm-less results', () => {
    const out = caseEffectsFromResults([
      res('a', 'with', true),
      res('a', 'without', false),
      res('b', null, true),
    ]);
    // Expected: one helped case; the legacy/agent result is ignored.
    expect(out.map((e) => [e.case_id, e.effect])).toEqual([['a', 'helped']]);
  });
});

describe('buildSkillCompare', () => {
  const paired = (...e: PairedExecution[]) => {
    const r = buildPairing(e);
    return { pairing: r.pairing, case_effects: r.case_effects, config: { agent_id: 'h1' } };
  };

  it('deltas, helped -> hurt, host_differs', () => {
    const base = paired(ex('a', 'with', 'pass'), ex('a', 'without', 'fail'));
    const head = {
      ...paired(ex('a', 'with', 'fail'), ex('a', 'without', 'pass'), ex('b', 'with', 'pass'), ex('b', 'without', 'pass')),
      config: { agent_id: 'h2' },
    };
    const s = buildSkillCompare(base, head);
    // Expected: lift went from +1 to -0.5 (head micro recall with 1/2, without 2/2 -> -0.5).
    expect(s.base_lift?.recall).toBe(1);
    expect(s.head_lift?.recall).toBe(-0.5);
    expect(s.lift_deltas.recall).toBe(-1.5);
    // Expected: a changed helped -> hurt; b is new in head -> absent in base.
    expect(s.effect_changes).toEqual([
      { case_id: 'a', case_name: 'n-a', base: 'helped', head: 'hurt' },
      { case_id: 'b', case_name: 'n-b', base: 'absent', head: 'no_effect_pass' },
    ]);
    expect(s.host_differs).toBe(true);
  });

  it('single_arm side: lifts null, effects single_arm', () => {
    const legacy = { pairing: null, case_effects: [], config: { agent_id: 'h1' } };
    const head = paired(ex('a', 'with', 'pass'), ex('a', 'without', 'fail'));
    const s = buildSkillCompare(legacy, head);
    // Expected: no lift on the legacy side, so no delta; the case is reported as single_arm -> helped.
    expect(s.base_lift).toBeNull();
    expect(s.lift_deltas.recall).toBeNull();
    expect(s.effect_changes).toEqual([{ case_id: 'a', case_name: 'n-a', base: 'single_arm', head: 'helped' }]);
    expect(s.host_differs).toBe(false);
  });
});
