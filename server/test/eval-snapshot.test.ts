import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage, LLMProvider, StructuredRequest } from '@devdigest/shared';
import type { Container } from '../src/platform/container.js';
import { EvalRunService } from '../src/modules/eval/run-service.js';

/**
 * AC-25 / AC-26: a run freezes cases + config at start. Edits made while the run is running
 * (case edit/delete, prompt change, skill body change) change neither the stored config, the
 * frozen cases, the result names nor the prompt the model sees. In-memory repo, test-local
 * gated LLM; the executor may only read the run row.
 */

const DIFF = ['diff --git a/src/a.ts b/src/a.ts', '--- a/src/a.ts', '+++ b/src/a.ts', '@@ -1,2 +1,3 @@', ' const a = 1;', '+const b = eval(x);', ' export {};'].join('\n');
const mustFind = { id: 'e1', kind: 'must_find', file: 'src/a.ts', start_line: 2, end_line: 2, severity: null, category: null, note: null };

class GatedLlm implements LLMProvider {
  readonly id = 'openrouter' as const;
  prompts: string[] = [];
  private firstCallStarted!: () => void;
  readonly started = new Promise<void>((r) => (this.firstCallStarted = r));
  private open!: () => void;
  private gate = new Promise<void>((r) => (this.open = r));
  release(): void {
    this.open();
  }
  async listModels() {
    return [];
  }
  async complete(): Promise<never> {
    throw new Error('not used');
  }
  async embed(): Promise<number[][]> {
    return [];
  }
  async completeStructured<T>(req: StructuredRequest<T>) {
    this.prompts.push(req.messages.map((m: ChatMessage) => m.content).join('\n'));
    this.firstCallStarted();
    await this.gate;
    const data = { verdict: 'comment', summary: 's', score: 50, findings: [] } as unknown as T;
    return { data, model: req.model, tokensIn: 1, tokensOut: 1, costUsd: 0.01, raw: '{}', attempts: 1 };
  }
}

function build() {
  const state = {
    cases: [
      { id: 'c1', name: 'alpha', status: 'active', inputDiff: DIFF, inputMeta: { title: 'T1', body: 'B1' }, expectedOutput: { expectations: [mustFind], strict: false } },
      { id: 'c2', name: 'beta', status: 'active', inputDiff: DIFF, inputMeta: { title: 'T2', body: 'B2' }, expectedOutput: { expectations: [mustFind], strict: false } },
    ],
    agent: { id: 'a1', provider: 'openrouter', model: 'm', systemPrompt: 'PROMPT V1', strategy: 'single-pass', version: 1 },
    skill: { id: 's1', name: 'sk', body: 'SKILL BODY V1', version: 1, enabled: true },
  };
  const calls: string[] = [];
  let run: Record<string, unknown> | undefined;
  const results: Record<string, unknown>[] = [];
  const copy = <T>(v: T): T => structuredClone(v);

  // Every method records its name; during execute() only the run-row methods are allowed.
  let executing = false;
  const guard = (name: string) => {
    calls.push(name);
    if (executing && !['getRun', 'setStatus', 'getRunStatus', 'insertResults', 'finish'].includes(name)) {
      throw new Error(`executor must not call ${name}`);
    }
  };
  const repo = {
    ownerName: async () => (guard('ownerName'), 'Agent'),
    snapshotForRun: async () => {
      guard('snapshotForRun');
      return {
        datasetVersion: 7,
        cases: copy(state.cases),
        agent: copy(state.agent),
        agentVersion: undefined,
        linkedSkills: [{ skill: copy(state.skill), order: 0 }],
        skill: undefined,
        hostLinksSkill: false,
        hostAgentName: undefined,
      };
    },
    insertRun: async (input: Record<string, unknown>) => {
      guard('insertRun');
      run = { ...copy(input), id: 'run-1', startedAt: new Date('2026-12-09T10:00:00Z'), finishedAt: null, metrics: null, costUsd: null, durationMs: null, error: null };
      return run as never;
    },
    activeRunFor: async () => (guard('activeRunFor'), undefined as never),
    getRun: async () => (guard('getRun'), { ...run, ownerName: 'Agent' } as never),
    setStatus: async () => guard('setStatus'),
    // the run stays `running` for the whole test (the executor re-reads it before every execution)
    getRunStatus: async () => (guard('getRunStatus'), 'running' as const),
    finish: async () => (guard('finish'), true),
    insertResults: async (rows: Record<string, unknown>[]) => {
      guard('insertResults');
      results.push(...rows);
    },
    failInterrupted: async () => 0,
    interruptActiveBatches: async () => 0,
  };
  const llm = new GatedLlm();
  let job!: () => Promise<void>;
  const svc = new EvalRunService({} as Container, {
    repo: repo as never,
    runInTx: (fn) => fn({} as never),
    schedule: (j) => {
      job = j;
    },
    llm: async () => llm,
    agents: { getById: async () => state.agent as never },
  });
  return {
    state,
    llm,
    results,
    calls,
    svc,
    getRun: () => run,
    runJob: async () => {
      executing = true;
      await job();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T10:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('run snapshot (AC-25, AC-26)', () => {
  it('edits made after start do not change config, frozen cases, results or the prompt', async () => {
    const t = build();
    await t.svc.start('ws', { kind: 'agent', id: 'a1' });
    const job = t.runJob();
    await t.llm.started;

    // edit + delete a case, change the prompt and the skill body while the first call is in flight
    t.state.cases[0]!.inputDiff = 'CHANGED DIFF';
    t.state.cases[0]!.name = 'alpha-renamed';
    t.state.cases.splice(1, 1);
    t.state.agent.systemPrompt = 'PROMPT V2';
    t.state.agent.version = 2;
    t.state.skill.body = 'SKILL BODY V2';
    t.state.skill.version = 2;

    t.llm.release();
    await job;

    const run = t.getRun()!;
    // the stored config keeps the prompt, version and skill body of the start state
    expect(run.config).toMatchObject({
      system_prompt: 'PROMPT V1',
      agent_version: 1,
      skills: [{ skill_id: 's1', version: 1, body: 'SKILL BODY V1' }],
    });
    // both cases are frozen with their start content, including the deleted one
    expect((run.frozenCases as { name: string; diff: string }[]).map((c) => [c.name, c.diff === DIFF])).toEqual([
      ['alpha', true],
      ['beta', true],
    ]);
    // the dataset version is the one read at start
    expect(run.datasetVersion).toBe(7);
    // result rows carry the frozen case names, also for the deleted and renamed cases
    expect(t.results.map((r) => r.caseName)).toEqual(['alpha', 'beta']);
    // every model call used the frozen prompt and skill, never the edited ones
    expect(t.llm.prompts).toHaveLength(2);
    for (const p of t.llm.prompts) {
      expect(p).toContain('PROMPT V1');
      expect(p).toContain('SKILL BODY V1');
      expect(p).not.toContain('PROMPT V2');
      expect(p).not.toContain('SKILL BODY V2');
      expect(p).not.toContain('CHANGED DIFF');
    }
  });

  it('executor reads nothing but the run row', async () => {
    const t = build();
    await t.svc.start('ws', { kind: 'agent', id: 'a1' });
    const before = t.calls.length;
    const job = t.runJob();
    await t.llm.started;
    t.llm.release();
    await job;
    // during execution only getRun / setStatus / getRunStatus / insertResults / finish were called
    // (any other repository method would have thrown and failed the run)
    expect(new Set(t.calls.slice(before))).toEqual(new Set(['getRun', 'setStatus', 'getRunStatus', 'insertResults', 'finish']));
    // and the run finished normally
    expect(t.results).toHaveLength(2);
  });
});
