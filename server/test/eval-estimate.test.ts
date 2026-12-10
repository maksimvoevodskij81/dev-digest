import { describe, it, expect } from 'vitest';
import type { EvalRunAllPlanRow, EvalRunEstimate } from '@devdigest/shared/contracts/eval-pipeline.js';
import { EvalRunEstimate as EvalRunEstimateSchema } from '@devdigest/shared/contracts/eval-pipeline.js';
import {
  armsFor,
  batchItemFrom,
  buildEstimate,
  buildRunAllPlan,
  executionsFor,
  exceedsBatchCap,
  historyExecutions,
  orderBatchOwners,
  perExecutionAverages,
  pickHistory,
  resolveSkillHost,
  runAllRowFrom,
  runnerDeadlineMs,
  selectBlockReason,
  shouldStoreQuote,
  type HistoryRun,
} from '../src/modules/eval/estimate.js';
import {
  EXECUTION_TIMEOUT_MS,
  MAX_BATCH_EXECUTIONS,
  TOO_MANY_EXECUTIONS,
} from '../src/modules/eval/constants.js';

const run = (over: Partial<HistoryRun> = {}): HistoryRun => ({
  owner_id: 'a1',
  model: 'm1',
  cost_usd: 0.1,
  duration_ms: 1000,
  cases_total: 1,
  trials: 1,
  arms: null,
  ...over,
});

const noBlock = {
  noHostAgent: false,
  cases: 3,
  missingApiKey: false,
  activeRunId: null,
  executions: 3,
};

const estimateInput = (over: Partial<Parameters<typeof buildEstimate>[0]> = {}) => ({
  ownerKind: 'agent' as const,
  ownerId: 'a1',
  hostAgentId: null,
  provider: 'openrouter' as const,
  model: 'm1',
  cases: 8,
  trials: 1,
  missingApiKey: false,
  activeRunId: null,
  skillDisabled: false,
  history: [] as HistoryRun[],
  ...over,
});

describe('executions math', () => {
  it('8 x 2 x 2 = 32', () => {
    // a skill owner runs two arms, so 8 cases x 2 trials x 2 arms is 32 executions
    expect(executionsFor(8, 2, armsFor('skill'))).toBe(32);
    // an agent owner runs one arm
    expect(armsFor('agent')).toBe(1);
  });

  it('an old run counts its own arms, legacy rows count one', () => {
    // a paired run of 4 cases x 3 trials has 24 executions
    expect(historyExecutions({ cases_total: 4, trials: 3, arms: 2 })).toBe(24);
    // a legacy skill run without arms counts as one arm
    expect(historyExecutions({ cases_total: 4, trials: 3, arms: null })).toBe(12);
  });
});

describe('per-execution averages', () => {
  it('averages exact: sum of costs over sum of executions', () => {
    const avg = perExecutionAverages([
      run({ cost_usd: 0.3, duration_ms: 3000, cases_total: 3 }),
      run({ cost_usd: 0.1, duration_ms: 1000, cases_total: 1 }),
    ]);
    // 0.4 / 4 executions = 0.1 per execution, not the mean of the run means
    expect(avg.cost_usd).toBeCloseTo(0.1, 10);
    // 4000 ms / 4 executions = 1000 ms
    expect(avg.duration_ms).toBe(1000);
  });

  it('null cost is excluded', () => {
    const avg = perExecutionAverages([
      run({ cost_usd: 0.2, cases_total: 2 }),
      run({ cost_usd: null, cases_total: 10 }),
    ]);
    // the unpriced run adds neither cost nor executions: 0.2 / 2
    expect(avg.cost_usd).toBeCloseTo(0.1, 10);
  });

  it('null duration is excluded from duration only', () => {
    const avg = perExecutionAverages([
      run({ cost_usd: 0.2, duration_ms: 2000, cases_total: 2 }),
      run({ cost_usd: 0.6, duration_ms: null, cases_total: 6 }),
    ]);
    // cost still uses both runs: 0.8 / 8
    expect(avg.cost_usd).toBeCloseTo(0.1, 10);
    // duration uses only the run that has one: 2000 / 2
    expect(avg.duration_ms).toBe(1000);
  });

  it('no usable run gives nulls', () => {
    // nothing to average means unknown, not zero
    expect(perExecutionAverages([])).toEqual({ cost_usd: null, duration_ms: null });
  });
});

describe('pickHistory', () => {
  it('owner tier -> model tier -> none', () => {
    const other = (i: number) => run({ owner_id: 'b', started_at: `2026-01-${10 + i}` });
    const mine = run({ owner_id: 'a1', started_at: '2026-01-01' });
    // the owner has a run with this model: owner tier wins over newer runs of others
    const owner = pickHistory([mine, other(1), other(2)], 'a1', 'm1');
    expect(owner.source).toBe('owner_model');
    // only the owner's own run is used
    expect(owner.runs).toHaveLength(1);
    // no run of this owner: fall back to runs of other owners with the model
    const model = pickHistory([other(1), other(2)], 'a1', 'm1');
    expect(model.source).toBe('model');
    // both others are used
    expect(model.runs).toHaveLength(2);
    // another model only: no history
    expect(pickHistory([run({ model: 'zzz' })], 'a1', 'm1')).toEqual({ source: 'none', runs: [] });
  });

  it('keeps newest 10 per owner and 20 per model, skipping unpriced runs', () => {
    const many = (owner: string, n: number) =>
      Array.from({ length: n }, (_, i) =>
        run({ owner_id: owner, started_at: `2026-02-${String(i + 1).padStart(2, '0')}` }),
      );
    // 15 own priced runs: only the newest 10 are used
    const own = pickHistory([...many('a1', 15), run({ cost_usd: null })], 'a1', 'm1');
    expect(own.runs).toHaveLength(10);
    // the newest own run (day 15) comes first
    expect(own.runs[0]?.started_at).toBe('2026-02-15');
    // 25 runs of others: only the newest 20 are used
    expect(pickHistory(many('b', 25), 'a1', 'm1').runs).toHaveLength(20);
  });
});

describe('selectBlockReason', () => {
  it('block reason order', () => {
    const all = { noHostAgent: true, cases: 0, missingApiKey: true, activeRunId: 'r9', executions: 500 };
    // no host agent outranks everything
    expect(selectBlockReason(all)?.reason).toBe('no_host_agent');
    // then no active cases
    expect(selectBlockReason({ ...all, noHostAgent: false })?.reason).toBe('no_active_cases');
    // then a missing key
    expect(selectBlockReason({ ...all, noHostAgent: false, cases: 1 })?.reason).toBe('missing_api_key');
    // then an active run, which carries its id
    expect(
      selectBlockReason({ ...all, noHostAgent: false, cases: 1, missingApiKey: false }),
    ).toEqual({ reason: 'run_active', active_run_id: 'r9' });
    // last the execution limit
    expect(
      selectBlockReason({ ...noBlock, executions: 101 }),
    ).toEqual({ reason: 'too_many_executions', active_run_id: null });
    // nothing wrong: no reason
    expect(selectBlockReason(noBlock)).toBeNull();
  });

  it('skill 60 x 1 = 120 -> too_many_executions, mentioning twice', () => {
    const est = buildEstimate(estimateInput({ ownerKind: 'skill', hostAgentId: 'h1', cases: 60 }));
    // 60 cases x 1 trial x 2 arms is 120 executions
    expect(est.executions).toBe(120);
    // 120 is over the limit of 100
    expect(est.blocking?.reason).toBe('too_many_executions');
    // the message tells that skill runs execute every case twice
    expect(TOO_MANY_EXECUTIONS(100, 2)).toMatch(/twice/);
    // the agent message does not mention it
    expect(TOO_MANY_EXECUTIONS(100, 1)).not.toMatch(/twice/);
  });
});

describe('buildEstimate', () => {
  it('prices executions with the owner history and labels the basis', () => {
    const est = buildEstimate(
      estimateInput({ history: [run({ cost_usd: 0.8, duration_ms: 8000, cases_total: 8 })] }),
    );
    // 8 executions x 0.1 per execution
    expect(est.cost_usd).toBeCloseTo(0.8, 10);
    // 8 executions x 1000 ms
    expect(est.duration_ms).toBe(8000);
    // basis says one owner run was used
    expect(est.basis).toEqual({ source: 'owner_model', runs_used: 1 });
    // an unblocked estimate has no reason
    expect(est.blocking).toBeNull();
  });

  it('no history gives null cost and duration with basis none', () => {
    const est = buildEstimate(estimateInput());
    // without history cost and time are unknown
    expect([est.cost_usd, est.duration_ms, est.basis.source]).toEqual([null, null, 'none']);
  });

  it('no host -> provider/model null, passes the contract', () => {
    const est = buildEstimate(
      estimateInput({ ownerKind: 'skill', provider: null, model: null, cases: 4 }),
    );
    // a skill without a host is blocked for that reason
    expect(est.blocking?.reason).toBe('no_host_agent');
    // provider and model are null only in this case
    expect([est.provider, est.model]).toEqual([null, null]);
    // the contract accepts exactly this shape
    expect(EvalRunEstimateSchema.safeParse(est).success).toBe(true);
  });

  it('adds the skill_disabled notice', () => {
    const est: EvalRunEstimate = buildEstimate(estimateInput({ skillDisabled: true }));
    // a disabled skill is flagged but not blocked
    expect([est.notices, est.blocking]).toEqual([['skill_disabled'], null]);
  });
});

const row = (over: Partial<EvalRunAllPlanRow> & { cost?: number | null; dur?: number | null; execs?: number }): EvalRunAllPlanRow => ({
  owner_kind: 'agent',
  owner_id: 'a',
  owner_name: 'A',
  host_agent: null,
  action: 'start',
  reason: null,
  active_run_id: null,
  estimate: {
    owner_kind: 'agent',
    owner_id: 'a',
    host_agent_id: null,
    provider: 'openrouter',
    model: 'm1',
    cases: 1,
    trials: 1,
    arms: 1,
    executions: over.execs ?? 4,
    per_execution: { cost_usd: null, duration_ms: null },
    cost_usd: over.cost === undefined ? 0.4 : over.cost,
    duration_ms: over.dur === undefined ? 4000 : over.dur,
    basis: { source: 'owner_model', runs_used: 1 },
    blocking: null,
    notices: [],
  },
  ...over,
});

describe('buildRunAllPlan', () => {
  it('cost_complete false with 1 owner without history', () => {
    const plan = buildRunAllPlan(
      [row({ owner_id: 'a' }), row({ owner_id: 'b', cost: null, dur: null })],
      null,
    );
    // the known cost is summed, the unknown owner is counted
    expect(plan.totals.cost_usd).toBeCloseTo(0.4, 10);
    // totals say the cost is a lower bound
    expect(plan.totals.cost_complete).toBe(false);
    // one owner has no history
    expect(plan.totals.owners_without_history).toBe(1);
    // a duration sum with a missing part is not shown
    expect(plan.totals.duration_ms).toBeNull();
  });

  it('complete plan sums cost, executions and duration', () => {
    const plan = buildRunAllPlan([row({ owner_id: 'a' }), row({ owner_id: 'b' })], 'batch-1');
    // two owners at 0.4 each
    expect(plan.totals.cost_usd).toBeCloseTo(0.8, 10);
    // runs are sequential, so durations add up
    expect(plan.totals.duration_ms).toBe(8000);
    // executions add up and the flag is true
    expect([plan.totals.executions, plan.totals.cost_complete]).toEqual([8, true]);
    // the active batch id and the cap are passed through
    expect([plan.active_batch_id, plan.max_executions]).toEqual(['batch-1', MAX_BATCH_EXECUTIONS]);
  });

  it('skip rows are not in totals', () => {
    const plan = buildRunAllPlan(
      [row({ owner_id: 'a' }), row({ owner_id: 'b', action: 'skip', reason: 'run_active', execs: 50 })],
      null,
    );
    // the skipped owner adds no executions and is not an owner to start
    expect([plan.totals.owners_to_start, plan.totals.executions]).toEqual([1, 4]);
    // the skipped row stays listed
    expect(plan.rows).toHaveLength(2);
  });

  it('nothing to start gives empty totals', () => {
    const plan = buildRunAllPlan([], null);
    // no owners: no cost, no duration, nothing to start
    expect([plan.totals.cost_usd, plan.totals.duration_ms, plan.totals.owners_to_start]).toEqual([null, null, 0]);
  });
});

describe('batch admission', () => {
  it('exceedsBatchCap 500 false / 501 true', () => {
    // exactly at the cap is allowed
    expect(exceedsBatchCap([{ executions: 300 }, { executions: 200 }])).toBe(false);
    // one over is rejected
    expect(exceedsBatchCap([{ executions: 300 }, { executions: 201 }])).toBe(true);
  });

  it('order agents then skills, by name', () => {
    const owners = [
      { owner_kind: 'skill' as const, owner_name: 'alpha', owner_id: '1' },
      { owner_kind: 'agent' as const, owner_name: 'zeta', owner_id: '2' },
      { owner_kind: 'agent' as const, owner_name: 'Beta', owner_id: '3' },
      { owner_kind: 'skill' as const, owner_name: 'Alpha', owner_id: '0' },
    ];
    // agents come first by name (case-insensitive), then skills by name with id as tie-break
    expect(orderBatchOwners(owners).map((o) => o.owner_id)).toEqual(['3', '2', '0', '1']);
  });

  it('host resolution 3 cases', () => {
    const linked = [
      { id: 'h2', name: 'Zed' },
      { id: 'h1', name: 'Amy' },
    ];
    // the latest run's host wins when it is still linked
    expect(resolveSkillHost('h2', linked)?.id).toBe('h2');
    // a host that is no longer linked falls back to the first linked agent by name
    expect(resolveSkillHost('gone', linked)?.id).toBe('h1');
    // no latest run: first linked agent by name
    expect(resolveSkillHost(null, linked)?.id).toBe('h1');
    // no linked agent at all: no host
    expect(resolveSkillHost('h1', [])).toBeNull();
  });

  it('builds queued, skipped and error rows', () => {
    const owner = {
      owner_kind: 'skill' as const,
      owner_id: 's1',
      owner_name: 'S',
      host_agent: { id: 'h', name: 'H' },
    };
    const queued = batchItemFrom({
      ...owner,
      outcome: 'prepared',
      run_id: 'r1',
      executions: 6,
      estimate: { cost_usd: 0.1, duration_ms: 10 },
    });
    // a prepared owner is queued with its run id and executions
    expect([queued.outcome, queued.run_id, queued.executions]).toEqual(['queued', 'r1', 6]);
    const skipped = batchItemFrom({ ...owner, outcome: 'skip', reason: 'run_active' });
    // a skipped owner has a reason and no run
    expect([skipped.outcome, skipped.reason, skipped.run_id]).toEqual(['skipped', 'run_active', null]);
    const failed = batchItemFrom({ ...owner, outcome: 'error', message: 'x'.repeat(500) });
    // an error row keeps a bounded message and no reason
    expect([failed.outcome, failed.reason, failed.message?.length]).toEqual(['error', null, 200]);
    // the confirm answer row mirrors the item
    expect(runAllRowFrom(queued)).toMatchObject({ outcome: 'queued', run_id: 'r1', owner_id: 's1' });
  });
});

describe('runner deadline and quote', () => {
  it('deadline formula', () => {
    // 10 executions x (120 s + 5 s) + 30 s = 1280 s
    expect(runnerDeadlineMs(10, EXECUTION_TIMEOUT_MS)).toBe(1_280_000);
    // no executions still leaves the base of 30 s
    expect(runnerDeadlineMs(0, EXECUTION_TIMEOUT_MS)).toBe(30_000);
  });

  it('quote stored only when executions equal', () => {
    // the same executions: the user's quote is stored
    expect(shouldStoreQuote({ executions: 16 }, 16)).toBe(true);
    // a case was added between estimate and start: recompute instead
    expect(shouldStoreQuote({ executions: 16 }, 18)).toBe(false);
    // no quote sent: nothing to store
    expect(shouldStoreQuote(undefined, 16)).toBe(false);
  });
});
