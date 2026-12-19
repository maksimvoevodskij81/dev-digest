import { describe, it, expect, vi } from 'vitest';
import { EvalEstimateService } from '../src/modules/eval/estimate-service.js';
import type {
  EstimateHistoryRow,
  RunAllCandidate,
} from '../src/modules/eval/repository.js';
import { ConfigError, NotFoundError, ValidationError } from '../src/platform/errors.js';
import type { Container } from '../src/platform/container.js';

const agent = (over: Partial<RunAllCandidate> = {}): RunAllCandidate => ({
  kind: 'agent',
  id: 'a1',
  name: 'Agent One',
  enabled: true,
  provider: 'openai',
  model: 'm1',
  casesActive: 3,
  linkedAgents: [],
  latestRunHostId: null,
  ...over,
});

const skill = (over: Partial<RunAllCandidate> = {}): RunAllCandidate => ({
  kind: 'skill',
  id: 's1',
  name: 'Skill One',
  enabled: true,
  provider: null,
  model: null,
  casesActive: 2,
  linkedAgents: [{ id: 'a1', name: 'Agent One', provider: 'openai' }],
  latestRunHostId: null,
  ...over,
});

const hist = (over: Partial<EstimateHistoryRow> = {}): EstimateHistoryRow => ({
  runId: 'r1',
  ownerKind: 'agent',
  ownerId: 'a1',
  model: 'm1',
  scope: 'full',
  trials: 1,
  arms: 1,
  costUsd: 0.3,
  durationMs: 3000,
  metrics: { cases_total: 3 },
  startedAt: new Date('2026-12-01T00:00:00Z'),
  ownerRank: 1,
  modelRank: 1,
  ...over,
});

const WRITE_METHODS = ['insertRun', 'insertBatch', 'insertBatchItems', 'setStatus', 'finish', 'insertResults'];

function setup(opts: {
  candidates: RunAllCandidate[];
  history?: EstimateHistoryRow[];
  active?: { id: string; ownerKind: 'agent' | 'skill'; ownerId: string }[];
  missingKeys?: string[];
  activeBatchId?: string;
  cases?: { id: string; status: string }[];
}) {
  const write = vi.fn();
  const repo = {
    runAllCandidates: vi.fn(async () => opts.candidates),
    listCases: vi.fn(async () => opts.cases ?? []),
    listActive: vi.fn(async () => opts.active ?? []),
    activeRunFor: vi.fn(async (_ws: string, o: { kind: string; id: string }) =>
      (opts.active ?? []).find((r) => r.ownerKind === o.kind && r.ownerId === o.id),
    ),
    activeBatch: vi.fn(async () => (opts.activeBatchId ? { id: opts.activeBatchId } : undefined)),
    estimateHistoryBulk: vi.fn(async () => opts.history ?? []),
    ...Object.fromEntries(WRITE_METHODS.map((m) => [m, write])),
  };
  const llm = vi.fn(async (p: string) => {
    if (opts.missingKeys?.includes(p)) throw new ConfigError('no key');
    return {} as never;
  });
  const service = new EvalEstimateService({} as Container, {
    repo: repo as never,
    llm: llm as never,
  });
  return { service, repo, llm, write };
}

describe('EvalEstimateService.estimate', () => {
  it('agent estimate basis owner_model', async () => {
    const { service } = setup({ candidates: [agent()], history: [hist()] });
    const e = await service.estimate('ws', { kind: 'agent', id: 'a1' }, { trials: 2 });
    // 3 cases x 2 trials x 1 arm; history: 0.3 over 3 executions = 0.1 each.
    expect(e.executions).toBe(6);
    expect(e.basis).toEqual({ source: 'owner_model', runs_used: 1 });
    expect(e.cost_usd).toBeCloseTo(0.6);
    expect(e.duration_ms).toBe(6000);
    expect(e.blocking).toBeNull();
  });

  it('fallback model tier when the owner has no run on that model', async () => {
    const { service } = setup({
      candidates: [agent()],
      history: [hist({ ownerId: 'other', ownerKind: 'agent' })],
    });
    const e = await service.estimate('ws', { kind: 'agent', id: 'a1' }, {});
    // Another owner's run on the same model -> workspace tier.
    expect(e.basis.source).toBe('model');
  });

  it('missing key -> missing_api_key, no model is called', async () => {
    const { service, llm } = setup({ candidates: [agent()], missingKeys: ['openai'] });
    const e = await service.estimate('ws', { kind: 'agent', id: 'a1' }, {});
    // The adapter is only resolved; nothing is invoked on it.
    expect(e.blocking?.reason).toBe('missing_api_key');
    expect(llm).toHaveBeenCalledTimes(1);
  });

  it('active run -> run_active + id', async () => {
    const { service } = setup({
      candidates: [agent()],
      active: [{ id: 'run9', ownerKind: 'agent', ownerId: 'a1' }],
    });
    const e = await service.estimate('ws', { kind: 'agent', id: 'a1' }, {});
    expect(e.blocking).toEqual({ reason: 'run_active', active_run_id: 'run9' });
  });

  it('skill without linked agent -> 200, provider/model null, no_host_agent', async () => {
    const { service } = setup({ candidates: [skill({ linkedAgents: [] })] });
    const e = await service.estimate('ws', { kind: 'skill', id: 's1' }, {});
    expect(e.provider).toBeNull();
    expect(e.model).toBeNull();
    expect(e.blocking?.reason).toBe('no_host_agent');
  });

  it('host not linked -> no_host_agent', async () => {
    const { service } = setup({ candidates: [agent(), skill()] });
    const e = await service.estimate('ws', { kind: 'skill', id: 's1' }, { host_agent_id: 'zzz' });
    expect(e.blocking?.reason).toBe('no_host_agent');
  });

  it('skill with host: 2 arms, host model used, disabled skill notice', async () => {
    const { service } = setup({ candidates: [agent(), skill({ enabled: false })] });
    const e = await service.estimate('ws', { kind: 'skill', id: 's1' }, { host_agent_id: 'a1' });
    // 2 cases x 1 trial x 2 arms.
    expect(e.executions).toBe(4);
    expect(e.model).toBe('m1');
    expect(e.host_agent_id).toBe('a1');
    expect(e.notices).toEqual(['skill_disabled']);
  });

  it('unknown owner -> 404; foreign subset ids -> validation error', async () => {
    const { service } = setup({ candidates: [agent()], cases: [{ id: 'c1', status: 'active' }] });
    await expect(service.estimate('ws', { kind: 'agent', id: 'nope' }, {})).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      service.estimate('ws', { kind: 'agent', id: 'a1' }, { case_ids: ['c1', 'x'] }),
    ).rejects.toBeInstanceOf(ValidationError);
    const ok = await service.estimate('ws', { kind: 'agent', id: 'a1' }, { case_ids: ['c1'] });
    expect(ok.cases).toBe(1);
  });

  it('forScope returns the quote numbers', async () => {
    const { service } = setup({ candidates: [agent()], history: [hist()] });
    const q = await service.forScope('ws', { kind: 'agent', id: 'a1' }, {});
    expect(q.executions).toBe(3);
    expect(q.cost_usd).toBeCloseTo(0.3);
  });
});

describe('EvalEstimateService.planRunAll', () => {
  it('disabled agent not listed, no-host skill skipped, running owner skipped with active_run_id', async () => {
    const { service } = setup({
      candidates: [
        agent(),
        agent({ id: 'a2', name: 'Off', enabled: false }),
        agent({ id: 'a3', name: 'Busy' }),
        skill({ linkedAgents: [] }),
      ],
      active: [{ id: 'run7', ownerKind: 'agent', ownerId: 'a3' }],
      activeBatchId: 'b1',
    });
    const plan = await service.planRunAll('ws');
    expect(plan.rows.map((r) => r.owner_id)).toEqual(['a1', 'a3', 's1']);
    const busy = plan.rows.find((r) => r.owner_id === 'a3')!;
    expect(busy).toMatchObject({ action: 'skip', reason: 'run_active', active_run_id: 'run7' });
    expect(plan.rows.find((r) => r.owner_id === 's1')).toMatchObject({ action: 'skip', reason: 'no_host_agent' });
    expect(plan.totals.owners_to_start).toBe(1);
    expect(plan.active_batch_id).toBe('b1');
  });

  it('50 owners / 3 models / 2 providers -> history called once, llm() once per provider+model pair', async () => {
    const models = ['m1', 'm2', 'm3'];
    const candidates = Array.from({ length: 50 }, (_, i) =>
      agent({
        id: `a${i}`,
        name: `Agent ${String(i).padStart(2, '0')}`,
        provider: i % 2 === 0 ? 'openai' : 'anthropic',
        model: models[i % 3]!,
      }),
    );
    const { service, repo, llm } = setup({ candidates });
    const plan = await service.planRunAll('ws');
    expect(plan.rows).toHaveLength(50);
    expect(repo.estimateHistoryBulk).toHaveBeenCalledTimes(1);
    // The probe always carries the model (AC-27: the personal remap depends on it): 2 providers x 3 models.
    expect(llm).toHaveBeenCalledTimes(6);
  });

  it('no write method is called by estimate or plan', async () => {
    const { service, write } = setup({ candidates: [agent(), skill()], history: [hist()] });
    await service.estimate('ws', { kind: 'agent', id: 'a1' }, {});
    await service.planRunAll('ws');
    expect(write).not.toHaveBeenCalled();
  });
});
