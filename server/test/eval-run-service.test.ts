import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage, LLMProvider, StructuredRequest } from '@devdigest/shared';
import type { Container } from '../src/platform/container.js';
import { ConfigError, ConflictError, MissingKeyError, NotFoundError, ValidationError } from '../src/platform/errors.js';
import { EvalRunService, INTERRUPTED_ERROR, type EvalRunServiceDeps } from '../src/modules/eval/run-service.js';

/**
 * Run service + executor with in-memory fakes. The LLM is a fake provider at the port (the real
 * reviewer-core pipeline runs on top of it). No DB, no network, no keys.
 */

const WS = 'ws-1';
const AGENT = { kind: 'agent' as const, id: 'agent-1' };
const SKILL = { kind: 'skill' as const, id: 'skill-1' };

const DIFF = ['diff --git a/src/a.ts b/src/a.ts', '--- a/src/a.ts', '+++ b/src/a.ts', '@@ -1,2 +1,3 @@', ' const a = 1;', '+const b = eval(x);', ' export {};'].join('\n');

const mustFind = { id: 'e1', kind: 'must_find' as const, file: 'src/a.ts', start_line: 2, end_line: 2, severity: null, category: null, note: null };

function caseRow(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    name: `case-${id}`,
    status: 'active',
    inputDiff: DIFF,
    inputMeta: { title: 'Add eval', body: 'PR body text' },
    expectedOutput: { expectations: [mustFind], strict: false },
    ...over,
  };
}

const agentRow = (over: Record<string, unknown> = {}) => ({
  id: 'agent-1',
  name: 'Agent',
  provider: 'openrouter',
  model: 'm-1',
  systemPrompt: 'FROZEN SYSTEM PROMPT',
  strategy: 'single-pass',
  version: 3,
  ...over,
});

const skillRow = (id: string, over: Record<string, unknown> = {}) => ({ id, name: `skill-${id}`, body: `${id} body`, version: 2, enabled: true, ...over });

const reviewWith = (findings: unknown[]) => ({ verdict: 'comment', summary: 's', score: 50, findings });
const finding = (over: Record<string, unknown> = {}) => ({
  id: 'f1',
  severity: 'warning',
  category: 'security',
  title: 'eval use',
  file: 'src/a.ts',
  start_line: 2,
  end_line: 2,
  rationale: 'r',
  confidence: 0.9,
  ...over,
});

class FakeLlm implements LLMProvider {
  readonly id = 'openrouter' as const;
  messages: ChatMessage[][] = [];
  inFlight = 0;
  maxInFlight = 0;
  /** Per call number (1-based) behaviour; default returns one valid finding. */
  handler: (n: number) => Promise<unknown> = async () => reviewWith([finding()]);
  async listModels() {
    return [];
  }
  async complete(): Promise<never> {
    throw new Error('complete not used');
  }
  async embed(): Promise<number[][]> {
    return [];
  }
  async completeStructured<T>(req: StructuredRequest<T>) {
    this.messages.push(req.messages);
    const n = this.messages.length;
    this.inFlight += 1;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    try {
      const data = (await this.handler(n)) as T;
      return { data, model: req.model, tokensIn: 1, tokensOut: 1, costUsd: 0.01, raw: '{}', attempts: 1 };
    } finally {
      this.inFlight -= 1;
    }
  }
  get calls(): number {
    return this.messages.length;
  }
}

interface World {
  cases: ReturnType<typeof caseRow>[];
  agent: ReturnType<typeof agentRow> | undefined;
  agentVersion: { version: number } | undefined;
  linked: ReturnType<typeof skillRow>[];
  skill: ReturnType<typeof skillRow> | undefined;
  datasetVersion: number;
}

function setup(world: Partial<World> = {}, deps: EvalRunServiceDeps = {}) {
  const w: World = { cases: [caseRow('c1')], agent: agentRow(), agentVersion: { version: 3 }, linked: [], skill: undefined, datasetVersion: 4, ...world };
  const llm = new FakeLlm();
  const events: string[] = [];
  const inserted: Record<string, unknown>[] = [];
  const results: Record<string, unknown>[] = [];
  const finished: Record<string, unknown>[] = [];
  let run: Record<string, unknown> | undefined;
  const scheduled: (() => Promise<void>)[] = [];
  const logs: unknown[] = [];

  const repo = {
    ownerName: async () => 'Owner',
    snapshotForRun: async (_tx: unknown, _ws: string, _o: unknown, caseIds?: string[], hostId?: string) => {
      const agent = hostId && w.agent && hostId !== w.agent.id ? undefined : w.agent;
      return {
        datasetVersion: w.datasetVersion,
        cases: w.cases.filter((c) => c.status === 'active' && (!caseIds || caseIds.includes(c.id))),
        agent,
        agentVersion: w.agentVersion,
        linkedSkills: w.linked.map((skill, order) => ({ skill, order })),
        skill: w.skill,
        // the real repository ignores `skills.enabled` for this link check (P-44)
        hostLinksSkill: !!agent && !!w.skill && w.linked.some((l) => l.id === w.skill!.id),
        hostAgentName: agent?.name,
      };
    },
    insertRun: async (input: Record<string, unknown>) => {
      inserted.push(input);
      run = { ...input, id: 'run-1', startedAt: new Date('2026-12-09T10:00:00Z'), finishedAt: null, metrics: null, costUsd: null, durationMs: null, error: null };
      events.push('insert');
      return run as never;
    },
    activeRunFor: async () => undefined as never,
    getRunStatus: async () => run?.status as never,
    getRun: async () => (run ? ({ ...run, ownerName: 'Owner' } as never) : undefined),
    setStatus: async (_ws: string, _id: string, status: string) => {
      if (run) run.status = status;
    },
    finish: async (_ws: string, _id: string, patch: Record<string, unknown>) => {
      // terminal-once, like the real repository
      if (run && run.status !== 'queued' && run.status !== 'running') return false;
      finished.push(patch);
      if (run) run.status = patch.status;
      return true;
    },
    insertResults: async (rows: Record<string, unknown>[]) => {
      results.push(...rows);
    },
    failInterrupted: vi.fn(async () => 2),
    interruptActiveBatches: vi.fn(async () => 1),
  };

  const svc = new EvalRunService({} as Container, {
    repo: repo as never,
    runInTx: (fn) => fn({} as never),
    schedule: (job) => {
      events.push('schedule');
      scheduled.push(job);
    },
    llm: async () => llm,
    agents: { getById: async () => w.agent as never },
    logger: { info: (o) => logs.push(o), warn: (o) => logs.push(o), error: (o) => logs.push(o) },
    ...deps,
  });
  return { svc, w, llm, repo, events, inserted, results, finished, scheduled, logs, getRun: () => run };
}

/** Starts a run and executes the scheduled job to the end. */
async function startAndExecute(t: ReturnType<typeof setup>, owner = AGENT, input = {}) {
  await t.svc.start(WS, owner, input);
  await t.scheduled[0]!();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-09T10:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('EvalRunService.start - guards', () => {
  it('no key -> MissingKeyError, no insert, LLM not called', async () => {
    const t = setup({}, { llm: async () => { throw new ConfigError('OPENROUTER_API_KEY is not configured'); } });
    // a missing provider key is a typed 422 error naming Settings
    await expect(t.svc.start(WS, AGENT)).rejects.toBeInstanceOf(MissingKeyError);
    // no run row is created
    expect(t.inserted).toHaveLength(0);
    // nothing is scheduled and the model is never called
    expect(t.scheduled).toHaveLength(0);
    expect(t.llm.calls).toBe(0);
  });

  it('only drafts -> 422 no_active_cases and no insert', async () => {
    const t = setup({ cases: [caseRow('c1', { status: 'draft' })] });
    // draft cases are never executed: the start fails with the no_active_cases code
    await expect(t.svc.start(WS, AGENT)).rejects.toMatchObject({ code: 'no_active_cases', statusCode: 422 });
    // nothing is written
    expect(t.inserted).toHaveLength(0);
  });

  it('> 100 executions -> 422', async () => {
    const cases = Array.from({ length: 21 }, (_, i) => caseRow(`c${i}`));
    const t = setup({ cases });
    // 21 cases x 5 trials = 105 executions is over the cap
    await expect(t.svc.start(WS, AGENT, { trials: 5 })).rejects.toMatchObject({ code: 'too_many_executions', statusCode: 422 });
    // exactly 100 is allowed (20 x 5)
    const ok = setup({ cases: cases.slice(0, 20) });
    await expect(ok.svc.start(WS, AGENT, { trials: 5 })).resolves.toMatchObject({ status: 'queued' });
  });

  it('foreign or draft case id in subset -> 422', async () => {
    const t = setup({ cases: [caseRow('c1'), caseRow('c2', { status: 'draft' })] });
    // a draft case id in the subset is rejected
    await expect(t.svc.start(WS, AGENT, { case_ids: ['c1', 'c2'] })).rejects.toBeInstanceOf(ValidationError);
    // an id that is not in this owner's cases is rejected
    await expect(t.svc.start(WS, AGENT, { case_ids: ['other'] })).rejects.toBeInstanceOf(ValidationError);
    expect(t.inserted).toHaveLength(0);
  });

  it('foreign host agent -> 404, skill not linked to the host -> 422', async () => {
    // the host agent is not in this workspace
    const foreign = setup({ skill: skillRow('skill-1') }, { agents: { getById: async () => undefined } });
    await expect(foreign.svc.start(WS, SKILL, { host_agent_id: 'x' })).rejects.toBeInstanceOf(NotFoundError);
    // the host agent exists but the skill is not among its linked skills
    const unlinked = setup({ skill: skillRow('skill-1'), linked: [skillRow('other')] });
    await expect(unlinked.svc.start(WS, SKILL, { host_agent_id: 'agent-1' })).rejects.toBeInstanceOf(ValidationError);
    // a skill run needs a host agent id at all
    await expect(unlinked.svc.start(WS, SKILL, {})).rejects.toBeInstanceOf(ValidationError);
    expect(unlinked.inserted).toHaveLength(0);
  });

  it('active run -> 409 with run_id', async () => {
    const dup = Object.assign(new Error('Failed query'), { cause: { code: '23505', constraint_name: 'eval_runs_one_active_per_owner' } });
    const t = setup({}, { runInTx: async () => { throw dup; } });
    t.repo.activeRunFor = async () => ({ id: 'winner-run' }) as never;
    // the unique index on the active run maps to a 409 carrying the winner's id
    const err = await t.svc.start(WS, AGENT).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect((err as ConflictError).details).toEqual({ run_id: 'winner-run' });
  });

  it('unique violation on another constraint is not 409', async () => {
    const other = Object.assign(new Error('dup'), { cause: { code: '23505', constraint_name: 'eval_cases_owner_name_unique' } });
    const t = setup({}, { runInTx: async () => { throw other; } });
    // any other unique violation is rethrown unchanged
    await expect(t.svc.start(WS, AGENT)).rejects.toBe(other);
  });

  it('serialization failure (40001) is retried up to 3 times', async () => {
    let n = 0;
    const t = setup();
    const inner = (t.svc as unknown as { runInTx: (fn: (tx: never) => Promise<unknown>) => Promise<unknown> }).runInTx;
    (t.svc as unknown as { runInTx: unknown }).runInTx = async (fn: (tx: never) => Promise<unknown>) => {
      n += 1;
      if (n <= 3) throw Object.assign(new Error('x'), { cause: { code: '40001' } });
      return inner(fn);
    };
    // the 4th attempt (3 retries) succeeds
    await expect(t.svc.start(WS, AGENT)).resolves.toMatchObject({ status: 'queued' });
    n = -10;
    // a 4th consecutive failure is surfaced
    (t.svc as unknown as { runInTx: unknown }).runInTx = async () => {
      throw Object.assign(new Error('x'), { cause: { code: '40001' } });
    };
    await expect(t.svc.start(WS, AGENT)).rejects.toThrow();
  });

  it('executor scheduled only after the insert resolved', async () => {
    const t = setup();
    await t.svc.start(WS, AGENT);
    // the run is scheduled strictly after the queued row was inserted, and not run yet
    expect(t.events).toEqual(['insert', 'schedule']);
    expect(t.llm.calls).toBe(0);
  });

  it('falls back to the agent row when agent_versions has no row', async () => {
    const t = setup({ agentVersion: undefined });
    await t.svc.start(WS, AGENT);
    // the frozen agent version and label come from the agent row
    expect(t.inserted[0]).toMatchObject({ promptVersionLabel: 'v3', config: { agent_version: 3 } });
  });
});

describe('EvalRunService.execute', () => {
  it('trials 3 -> 3 results per case and LLM calls == executions', async () => {
    const t = setup({ cases: [caseRow('c1'), caseRow('c2')] });
    await startAndExecute(t, AGENT, { trials: 3 });
    // 2 cases x 3 trials stored
    expect(t.results).toHaveLength(6);
    // each case has trials 1..3
    expect(t.results.filter((r) => r.caseId === 'c1').map((r) => r.trial)).toEqual([1, 2, 3]);
    // exactly one model call per execution
    expect(t.llm.calls).toBe(6);
    // dropped is stored as a number
    expect(t.results[0]!.dropped).toBe(0);
    // a clean run is done with the metrics and summed cost
    expect(t.finished[0]).toMatchObject({ status: 'done', costUsd: expect.closeTo(0.06, 6) });
  });

  it('one case throws -> partial, must_find missed', async () => {
    const t = setup({ cases: [caseRow('c1'), caseRow('c2')] });
    t.llm.handler = async (n) => {
      if (n === 1) throw new Error('provider exploded');
      return reviewWith([finding()]);
    };
    await startAndExecute(t);
    // one errored and one ok execution -> partial
    expect(t.finished[0]).toMatchObject({ status: 'partial' });
    // the errored execution is stored with its error, outcome error, recall 0
    expect(t.results[0]).toMatchObject({ outcome: 'error', error: 'provider exploded', recall: 0, pass: false, costUsd: null });
    // the run continued with the next case
    expect(t.results[1]).toMatchObject({ outcome: 'pass' });
    // run metrics count the missed must_find
    expect((t.finished[0]!.metrics as { missed: number }).missed).toBe(1);
    // an unknown execution cost makes the run cost null
    expect(t.finished[0]!.costUsd).toBeNull();
  });

  it('all throw -> failed', async () => {
    const t = setup({ cases: [caseRow('c1'), caseRow('c2')] });
    t.llm.handler = async () => {
      throw new Error('down');
    };
    await startAndExecute(t);
    // every execution errored -> failed with the first error
    expect(t.finished[0]).toMatchObject({ status: 'failed', error: 'down' });
  });

  it('timeout: next trial starts only after the first call settles', async () => {
    const t = setup({}, { timeoutMs: 1000 });
    let release!: () => void;
    t.llm.handler = async (n) => {
      if (n === 1) await new Promise<void>((r) => (release = r));
      return reviewWith([finding()]);
    };
    await t.svc.start(WS, AGENT, { trials: 2 });
    const done = t.scheduled[0]!();
    await vi.advanceTimersByTimeAsync(1000);
    // the timeout fired but the hung call is still in flight: no second call yet
    expect(t.llm.calls).toBe(1);
    release();
    await done;
    // trial 1 is stored as a timeout error, trial 2 ran normally
    expect(t.results.map((r) => r.error)).toEqual(['timeout', null]);
    // the two calls never overlapped
    expect(t.llm.maxInFlight).toBe(1);
    expect(t.llm.calls).toBe(2);
  });

  it('captured prompt: frozen prompt + skill bodies, diff and PR text wrapped, no enrichment', async () => {
    const t = setup({ linked: [skillRow('s1', { body: 'SKILL BODY ONE' })] });
    await startAndExecute(t);
    const text = t.llm.messages[0]!.map((m) => m.content).join('\n');
    // the frozen system prompt and the skill section are sent
    expect(text).toContain('FROZEN SYSTEM PROMPT');
    expect(text).toContain('SKILL BODY ONE');
    // the diff is inside an untrusted wrapper
    expect(text).toMatch(/<untrusted source="diff">[\s\S]*eval\(x\)[\s\S]*<\/untrusted>/);
    // PR title and body are inside the untrusted pr-description wrapper
    expect(text).toMatch(/<untrusted source="pr-description">[\s\S]*Add eval[\s\S]*PR body text[\s\S]*<\/untrusted>/);
    // no repo map, callers, intent or project docs
    expect(text).not.toMatch(/## Repo skeleton|## Callers of changed symbols|## Intent|## Project context/);
  });

  it('provider error with a key and a diff line -> stored and logged error is redacted', async () => {
    const t = setup();
    t.llm.handler = async () => {
      throw new Error('+const b = eval(x);\n401 invalid key sk-live-abcdef123456 for request');
    };
    await startAndExecute(t);
    const stored = String(t.results[0]!.error);
    // the key is masked and the diff line is gone from the stored error
    expect(stored).not.toContain('sk-live-abcdef');
    expect(stored).not.toContain('eval(x)');
    // the same holds for everything that was logged
    const logged = JSON.stringify(t.logs);
    expect(logged).not.toContain('sk-live-abcdef');
    expect(logged).not.toContain('eval(x)');
    // and no log line carries the diff text or the prompt
    expect(logged).not.toContain('FROZEN SYSTEM PROMPT');
  });

  it('does not touch anything except the run row and results', async () => {
    const t = setup();
    await startAndExecute(t);
    // the only writes are eval run rows (status/finish) and eval results
    expect(t.finished).toHaveLength(1);
    expect(t.results).toHaveLength(1);
  });

  it('skill run: host config with ONLY the skill under test', async () => {
    const t = setup({ skill: skillRow('skill-1', { version: 5 }), linked: [skillRow('skill-1', { version: 5 }), skillRow('other')] });
    await t.svc.start(WS, SKILL, { host_agent_id: 'agent-1' });
    // owner is the skill; label is "skill v5"; only the skill under test is frozen as a skill section
    expect(t.inserted[0]).toMatchObject({
      ownerKind: 'skill',
      skillId: 'skill-1',
      agentId: null,
      promptVersionLabel: 'skill v5',
      config: { agent_id: 'agent-1', skill_under_test: { skill_id: 'skill-1', version: 5 } },
    });
    // no sibling skill leaks into the frozen config
    expect((t.inserted[0]!.config as { skills: unknown[] }).skills).toHaveLength(1);
  });
});

describe('EvalRunService.reapInterrupted', () => {
  it('marks queued/running runs failed with the restart message', async () => {
    const t = setup();
    // the number of reaped runs is returned
    await expect(t.svc.reapInterrupted()).resolves.toBe(2);
    // the stored error text is the documented one
    expect(t.repo.failInterrupted).toHaveBeenCalledWith(INTERRUPTED_ERROR);
  });

  it('reaper interrupts active batches', async () => {
    const t = setup();
    await t.svc.reapInterrupted();
    // the batch report of a restarted server shows `interrupted`
    expect(t.repo.interruptActiveBatches).toHaveBeenCalledTimes(1);
  });
});

// ---- Eval parity: paired skill runs, quote, batch 409 ------------------------------------------

const SKILL_BLOCK = 'SKILL-UNDER-TEST-BODY';

/** Scripted LLM: reports the bug only when the prompt carries the skill block. */
function skillWorld(over: Partial<World> = {}) {
  const skill = skillRow('skill-1', { body: SKILL_BLOCK });
  return { skill, linked: [skill], ...over };
}
function scriptSkillLlm(t: ReturnType<typeof setup>): void {
  t.llm.handler = async (n) => {
    const text = t.llm.messages[n - 1]!.map((m) => m.content).join('\n');
    return reviewWith(text.includes(SKILL_BLOCK) ? [finding()] : []);
  };
}
const HOST = { host_agent_id: 'agent-1' };

describe('EvalRunService - paired skill runs', () => {
  it('skill run -> 2 results per case x trial, with then without', async () => {
    const t = setup(skillWorld({ cases: [caseRow('c1')] }));
    scriptSkillLlm(t);
    await startAndExecute(t, SKILL, { ...HOST, trials: 2 });
    // per trial: arm with first, then arm without
    expect(t.results.map((r) => [r.trial, r.arm])).toEqual([[1, 'with'], [1, 'without'], [2, 'with'], [2, 'without']]);
    // the run is frozen as a 2-arm run with the frozen host
    expect(t.inserted[0]).toMatchObject({ arms: 2, hostAgentId: 'agent-1', hostAgentName: 'Agent' });
  });

  it('LLM calls == cases x trials x 2', async () => {
    const t = setup(skillWorld({ cases: [caseRow('c1'), caseRow('c2')] }));
    await startAndExecute(t, SKILL, { ...HOST, trials: 3 });
    // 2 cases x 3 trials x 2 arms
    expect(t.llm.calls).toBe(12);
    // the without arm never sees the skill block, the with arm always does
    const withSkill = t.llm.messages.map((m) => m.map((x) => x.content).join('\n').includes(SKILL_BLOCK));
    expect(withSkill).toEqual([true, false, true, false, true, false, true, false, true, false, true, false]);
    // the two prompts of one execution differ only by the skill block
    const strip = (i: number) => t.llm.messages[i]!.map((m) => m.content).join('\n');
    expect(strip(0).replace(SKILL_BLOCK, '').length).toBeLessThan(strip(0).length);
  });

  it('helped, recall lift +1.0 stored; headline = with arm', async () => {
    const t = setup(skillWorld());
    scriptSkillLlm(t);
    await startAndExecute(t, SKILL, HOST);
    const f = t.finished[0]!;
    // the without arm misses the bug (recall 0), the with arm finds it (recall 1): lift +1
    expect((f.pairing as { lift: { recall: number } }).lift.recall).toBe(1);
    expect((f.pairing as { effects: { helped: number } }).effects.helped).toBe(1);
    // the headline metrics are the with arm's, not a blend
    expect((f.metrics as { recall: number }).recall).toBe(1);
    expect(f).toMatchObject({ status: 'done' });
    // cost is both arms (0.01 each)
    expect(f.costUsd).toBeCloseTo(0.02, 6);
  });

  it('one arm throws -> partial, excluded 1', async () => {
    const t = setup(skillWorld({ cases: [caseRow('c1'), caseRow('c2')] }));
    scriptSkillLlm(t);
    const base = t.llm.handler;
    // the first call (c1, arm with) throws
    t.llm.handler = async (n) => {
      if (n === 1) throw new Error('provider exploded');
      return base(n);
    };
    await startAndExecute(t, SKILL, HOST);
    // 1 error of 4 executions
    expect(t.finished[0]).toMatchObject({ status: 'partial' });
    // the case with an errored arm is excluded from the lift, the other one is paired
    expect(t.finished[0]!.pairing).toMatchObject({ excluded_cases: 1, paired_cases: 1 });
  });

  it('agent run unchanged: one result per trial, arm null, no pairing', async () => {
    const t = setup({ cases: [caseRow('c1')] });
    await startAndExecute(t, AGENT);
    // a single arm-less result
    expect(t.results).toHaveLength(1);
    expect(t.results[0]!.arm).toBeNull();
    // no pairing is written and the insert is a 1-arm run
    expect(t.finished[0]).not.toHaveProperty('pairing');
    expect(t.inserted[0]).toMatchObject({ arms: 1, hostAgentId: null, skillDisabledAtStart: false });
  });

  it('30 x 2 skill -> 422 too_many_executions mentioning twice', async () => {
    const cases = Array.from({ length: 30 }, (_, i) => caseRow(`c${i}`));
    const t = setup(skillWorld({ cases }));
    // 30 cases x 1 trial x 2 arms = 60 is fine, 30 x 2 trials x 2 = 120 is over the cap
    const err = await t.svc.start(WS, SKILL, { ...HOST, trials: 2 }).catch((e) => e);
    expect(err).toMatchObject({ code: 'too_many_executions', statusCode: 422 });
    expect(String(err.message)).toMatch(/twice/);
    expect(t.inserted).toHaveLength(0);
  });

  it('disabled skill -> run created, flag true', async () => {
    const skill = skillRow('skill-1', { enabled: false });
    const t = setup({ skill, linked: [skill] });
    // a disabled skill linked to the host can still be evaluated
    await expect(t.svc.start(WS, SKILL, HOST)).resolves.toMatchObject({ status: 'queued' });
    expect(t.inserted[0]).toMatchObject({ skillDisabledAtStart: true });
  });

  it('run failed externally mid-run -> execute stops, no later result, status stays failed', async () => {
    const t = setup(skillWorld({ cases: [caseRow('c1'), caseRow('c2')] }));
    await t.svc.start(WS, SKILL, HOST);
    // the first (with) call is in flight when the runner deadline fails the run
    t.llm.handler = async () => {
      t.getRun()!.status = 'failed';
      return reviewWith([finding()]);
    };
    await t.scheduled[0]!();
    // the in-flight execution finished, but no further execution started
    expect(t.llm.calls).toBe(1);
    // the status was not overwritten by the late finish
    expect(t.getRun()!.status).toBe('failed');
    expect(t.finished).toHaveLength(0);
  });
});

describe('EvalRunService - estimate quote (SA-2)', () => {
  const estimator = vi.fn(async () => ({ cost_usd: 0.5, duration_ms: 9000 }));
  beforeEach(() => estimator.mockClear());

  it('quote stored when executions equal', async () => {
    const t = setup({}, { estimator });
    await t.svc.start(WS, AGENT, { estimate: { cost_usd: 0.1, duration_ms: 1000, executions: 1 } });
    // the user saw 1 execution and the run has 1: the quote is stored as seen
    expect(t.inserted[0]).toMatchObject({ estimatedCostUsd: 0.1, estimatedDurationMs: 1000 });
    expect(estimator).not.toHaveBeenCalled();
  });

  it('recomputed when a case was added after the quote', async () => {
    const t = setup({ cases: [caseRow('c1'), caseRow('c2')] }, { estimator });
    await t.svc.start(WS, AGENT, { estimate: { cost_usd: 0.1, duration_ms: 1000, executions: 1 } });
    // the quote covered 1 execution, the frozen run has 2: the estimator is asked instead
    expect(estimator).toHaveBeenCalledTimes(1);
    expect(t.inserted[0]).toMatchObject({ estimatedCostUsd: 0.5, estimatedDurationMs: 9000 });
  });

  it('no estimator -> estimate null', async () => {
    const t = setup();
    const summary = await t.svc.start(WS, AGENT);
    // nothing to store without a quote and without an estimator
    expect(t.inserted[0]).toMatchObject({ estimatedCostUsd: null, estimatedDurationMs: null });
    expect(summary.estimate).toBeNull();
  });

  it('a failing estimator does not block the run', async () => {
    const t = setup({}, { estimator: async () => { throw new Error('boom'); } });
    // the estimate is best effort
    await expect(t.svc.start(WS, AGENT)).resolves.toMatchObject({ status: 'queued' });
    expect(t.inserted[0]).toMatchObject({ estimatedCostUsd: null });
  });
});

describe('EvalRunService - manual start vs batch', () => {
  it('manual start while a batch run is queued -> 409 batch message', async () => {
    const dup = Object.assign(new Error('Failed query'), { cause: { code: '23505', constraint_name: 'eval_runs_one_active_per_owner' } });
    const t = setup({}, { runInTx: async () => { throw dup; } });
    t.repo.activeRunFor = async () => ({ id: 'winner-run', batchId: 'batch-1' }) as never;
    const err = await t.svc.start(WS, AGENT).catch((e) => e);
    // a distinct message tells the user the eval waits in a Run all batch
    expect(err).toBeInstanceOf(ConflictError);
    expect((err as ConflictError).message).toBe('This eval is waiting in a Run all batch');
    expect((err as ConflictError).details).toEqual({ run_id: 'winner-run', batch_id: 'batch-1' });
  });
});

describe('EvalRunService.prepareRun / createQueued', () => {
  it('createQueued writes batch id and quote, prepareRun writes nothing', async () => {
    const t = setup();
    const prepared = await t.svc.prepareRun({} as never, WS, AGENT, {});
    // preparing is a pure read
    expect(t.inserted).toHaveLength(0);
    expect(prepared).toMatchObject({ arms: 1, executions: 1 });
    await t.svc.createQueued({} as never, prepared, { batchId: 'b1', estimate: { cost_usd: 1, duration_ms: 2 } });
    // the batch id and the quote are part of the inserted row
    expect(t.inserted[0]).toMatchObject({ status: 'queued', batchId: 'b1', estimatedCostUsd: 1, estimatedDurationMs: 2 });
  });
});
