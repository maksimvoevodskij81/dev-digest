import { describe, it, expect, vi } from 'vitest';
import type { Agent, Skill } from '@devdigest/shared';
import type { EvalFrozenConfig, EvalMetrics } from '@devdigest/shared/contracts/eval-pipeline.js';
import { NotFoundError, ValidationError } from '../src/platform/errors.js';
import type { Container } from '../src/platform/container.js';
import {
  EvalQueryService,
  type AgentsPort,
  type EvalQueryRepo,
  type SkillsPort,
} from '../src/modules/eval/query-service.js';
import type { EvalRunDetailRow, EvalRunSummaryRow, TrendRow } from '../src/modules/eval/repository.js';

const WS = 'ws1';
const NOW = new Date('2026-12-09T12:00:00.000Z'); // fixed clock

const metrics = (o: Partial<EvalMetrics> = {}): EvalMetrics => ({
  recall: 0.8, precision: 0.8, grounding_pass_rate: 0.9, invalid_citations: 0, citations_total: 10,
  tp: 4, fp: 1, missed: 1, unlabeled: 0, cases_passed: 3, cases_total: 4, ...o,
});

const config = (o: Partial<EvalFrozenConfig> = {}): EvalFrozenConfig => ({
  agent_id: 'a1', agent_version: 1, provider: 'openrouter', model: 'm1', system_prompt: 'old prompt',
  strategy: 'single-pass', skills: [], skill_under_test: null, ...o,
});

const runRow = (o: Partial<EvalRunDetailRow> = {}): EvalRunDetailRow =>
  ({
    id: 'r1', workspaceId: WS, ownerKind: 'agent', ownerId: 'a1', agentId: 'a1', skillId: null,
    ownerName: 'Agent', status: 'done', scope: 'full', trials: 1, datasetVersion: 1, caseIds: ['c1'],
    model: 'm1', provider: 'openrouter', promptVersionLabel: 'v1', metrics: metrics(), costUsd: 0.1,
    durationMs: 1000, startedAt: new Date('2026-12-01T10:00:00.000Z'),
    finishedAt: new Date('2026-12-01T10:01:00.000Z'), error: null, frozenCases: [], config: config(), ...o,
  }) as unknown as EvalRunDetailRow;

const agent = (o: Partial<Agent> = {}): Agent =>
  ({
    id: 'a1', name: 'Agent', description: '', provider: 'openrouter', model: 'm1', system_prompt: 'current prompt',
    enabled: true, version: 3, strategy: 'single-pass', ci_fail_on: 'critical', repo_intel: true, ...o,
  }) as Agent;

const skill = (o: Partial<Skill> = {}): Skill => ({ id: 's1', name: 'Skill', version: 4, ...o }) as Skill;

function setup(opts: { runs?: EvalRunDetailRow[]; agent?: Agent | undefined; skill?: Skill } = {}) {
  const runs = new Map((opts.runs ?? []).map((r) => [r.id, r]));
  const repo = {
    // a run is visible only inside its workspace
    getRun: vi.fn(async (ws: string, id: string) => (ws === WS ? runs.get(id) : undefined)),
    listByRun: vi.fn(async () => []),
    listHistory: vi.fn(async (_ws: string, _o: unknown, limit = 50) => [...runs.values()].slice(0, limit)),
    listTrend: vi.fn(async (): Promise<TrendRow[]> => []),
    latestFull: vi.fn(async () => undefined),
    previousComparable: vi.fn(async () => undefined),
    previousFull: vi.fn(async () => undefined),
    dashboardSkillRows: vi.fn(async () => []),
    listActive: vi.fn(async () => [] as EvalRunSummaryRow[]),
    activeRunFor: vi.fn(async () => undefined),
    recentAgentRuns: vi.fn(async () => [] as EvalRunSummaryRow[]),
    dashboardAgentRows: vi.fn(async () => []),
    countActiveCases: vi.fn(async () => 0),
    countByOwner: vi.fn(async () => 0),
    listCases: vi.fn(async () => []),
    ownerName: vi.fn(async () => 'Agent' as string | undefined),
  } as unknown as EvalQueryRepo & Record<string, ReturnType<typeof vi.fn>>;
  const agents = {
    get: vi.fn(async () => ('agent' in opts ? opts.agent : agent())),
    update: vi.fn(async (_ws: string, _id: string, p) => agent({ ...p, version: 4 })),
  } as unknown as AgentsPort & { update: ReturnType<typeof vi.fn> };
  const skills = {
    get: vi.fn(async () => opts.skill ?? skill()),
    restore: vi.fn(async (_ws: string, _id: string, v: number) => skill({ version: v + 10 })),
  } as unknown as SkillsPort & { restore: ReturnType<typeof vi.fn> };
  const svc = new EvalQueryService({} as Container, {
    repo, agents, skills, now: () => NOW, datasetVersion: async () => 2,
  });
  return { svc, repo, agents, skills };
}

describe('EvalQueryService.promote', () => {
  it('promote current config -> 422 Already current, no new version', async () => {
    const same = runRow({ config: config({ system_prompt: 'current prompt' }) });
    const { svc, agents } = setup({ runs: [same] });
    // Expected: equal frozen/current config is refused and nothing is written.
    await expect(svc.promote(WS, 'r1')).rejects.toThrow(ValidationError);
    await expect(svc.promote(WS, 'r1')).rejects.toThrow('Already current');
    expect(agents.update).not.toHaveBeenCalled();
  });

  it('agent run -> update with exactly the frozen provider/model/prompt/strategy', async () => {
    const { svc, agents } = setup({ runs: [runRow()] });
    const res = await svc.promote(WS, 'r1');
    // Expected: skills are not part of the patch (links stay unchanged); new version comes from the agent.
    expect(agents.update).toHaveBeenCalledWith(WS, 'a1', {
      provider: 'openrouter', model: 'm1', system_prompt: 'old prompt', strategy: 'single-pass',
    });
    expect(res).toEqual({ owner_kind: 'agent', owner_id: 'a1', new_version: 4 });
  });

  it('promote skill run -> restore(frozen version)', async () => {
    const run = runRow({
      ownerKind: 'skill', ownerId: 's1', agentId: null, skillId: 's1',
      config: config({ skill_under_test: { skill_id: 's1', version: 2 } }),
    });
    const { svc, skills, agents } = setup({ runs: [run] });
    const res = await svc.promote(WS, 'r1');
    // Expected: restore to the frozen version 2; the agents service is not used.
    expect(skills.restore).toHaveBeenCalledWith(WS, 's1', 2);
    expect(agents.update).not.toHaveBeenCalled();
    expect(res.owner_kind).toBe('skill');
  });

  it('skill run already on the frozen version -> 422', async () => {
    const run = runRow({
      ownerKind: 'skill', ownerId: 's1', agentId: null, skillId: 's1',
      config: config({ skill_under_test: { skill_id: 's1', version: 4 } }),
    });
    const { svc, skills } = setup({ runs: [run] });
    await expect(svc.promote(WS, 'r1')).rejects.toThrow('Already current');
    expect(skills.restore).not.toHaveBeenCalled();
  });

  it('foreign run id in promote -> NotFoundError', async () => {
    const { svc, agents } = setup({ runs: [runRow()] });
    await expect(svc.promote('other-ws', 'r1')).rejects.toThrow(NotFoundError);
    expect(agents.update).not.toHaveBeenCalled();
  });
});

describe('EvalQueryService read paths', () => {
  it('foreign run id in detail/compare -> NotFoundError', async () => {
    const { svc } = setup({ runs: [runRow(), runRow({ id: 'r2' })] });
    await expect(svc.getRun('other-ws', 'r1')).rejects.toThrow(NotFoundError);
    await expect(svc.compare('other-ws', 'r1', 'r2')).rejects.toThrow(NotFoundError);
    await expect(svc.compare(WS, 'r1', 'missing')).rejects.toThrow(NotFoundError);
  });

  it('compare across owners -> 422', async () => {
    const { svc } = setup({ runs: [runRow(), runRow({ id: 'r2', ownerId: 'a2', agentId: 'a2' })] });
    await expect(svc.compare(WS, 'r1', 'r2')).rejects.toThrow(ValidationError);
  });

  it('compare orders older -> newer and flags the run equal to the current config', async () => {
    const older = runRow({ id: 'r-old', startedAt: new Date('2026-12-01T10:00:00.000Z') });
    const newer = runRow({
      id: 'r-new', startedAt: new Date('2026-12-02T10:00:00.000Z'),
      config: config({ system_prompt: 'current prompt' }),
    });
    const { svc } = setup({ runs: [older, newer] });
    const res = await svc.compare(WS, 'r-new', 'r-old'); // reversed on purpose
    // Expected: base = older, head = newer; only the head matches the live agent.
    expect(res.base.id).toBe('r-old');
    expect(res.head.id).toBe('r-new');
    expect(res.is_current).toEqual({ base: false, head: true });
  });

  it('getRun returns the detail', async () => {
    const { svc } = setup({ runs: [runRow()] });
    const res = await svc.getRun(WS, 'r1');
    expect(res.id).toBe('r1');
    expect(res.config.system_prompt).toBe('old prompt');
  });

  it('trend not limited by history size (60 runs)', async () => {
    const { svc, repo } = setup();
    const rows: TrendRow[] = Array.from({ length: 60 }, (_, i) => ({
      id: `r${i}`, status: 'done', startedAt: new Date(NOW.getTime() - (60 - i) * 3_600_000), datasetVersion: 1,
      promptVersionLabel: 'v1', model: 'm1', metrics: metrics(), trials: 1, costUsd: 0.1,
    }));
    repo.listTrend.mockResolvedValue(rows);
    repo.listHistory.mockResolvedValue(rows.slice(0, 50) as never);
    const res = await svc.overview(WS, { kind: 'agent', id: 'a1' }, 30);
    // Expected: 60 trend points although history is capped at 50.
    expect(res.trend).toHaveLength(60);
    expect(repo.listHistory).toHaveBeenCalledWith(WS, { kind: 'agent', id: 'a1' }, 50);
    expect(res.dataset_version).toBe(2);
  });

  it('overview: range filter uses the clock, unknown owner -> 404', async () => {
    const { svc, repo } = setup();
    await svc.overview(WS, { kind: 'agent', id: 'a1' }, 7);
    const since = repo.listTrend.mock.calls[0]![2] as Date;
    expect(since.toISOString()).toBe('2026-12-02T12:00:00.000Z');
    repo.ownerName.mockResolvedValue(undefined);
    await expect(svc.overview(WS, { kind: 'agent', id: 'zz' })).rejects.toThrow(NotFoundError);
  });

  it('overview: previous comparable is looked up from the latest full run', async () => {
    const latest = runRow({ id: 'r2', datasetVersion: 5 });
    const { svc, repo } = setup();
    repo.latestFull.mockResolvedValue(latest as never);
    await svc.overview(WS, { kind: 'agent', id: 'a1' });
    expect(repo.previousComparable).toHaveBeenCalledWith(WS, { kind: 'agent', id: 'a1' }, 5, latest.startedAt);
  });

  it('dashboard: agent with no runs has last_full null', async () => {
    const { svc, repo } = setup();
    repo.dashboardAgentRows.mockResolvedValue([
      { agent: { id: 'a1', name: 'Agent', model: 'm1', enabled: true }, casesActive: 2, runs: [] },
    ]);
    const res = await svc.dashboard(WS);
    expect(res.agents[0]).toMatchObject({ last_full: null, recall_trend: [], cases_active: 2 });
  });

  it('dashboard: recall trend is oldest -> newest, recents come only from the agent-runs query', async () => {
    const newer = runRow({ id: 'n', metrics: metrics({ recall: 0.9 }) });
    const older = runRow({ id: 'o', metrics: metrics({ recall: 0.5 }) });
    const { svc, repo } = setup();
    repo.dashboardAgentRows.mockResolvedValue([
      { agent: { id: 'a1', name: 'Agent', model: 'm1', enabled: true }, casesActive: 1, runs: [newer, older] },
    ]);
    const res = await svc.dashboard(WS);
    expect(res.agents[0]!.last_full!.id).toBe('n');
    expect(res.agents[0]!.recall_trend).toEqual([0.5, 0.9]);
    expect(repo.recentAgentRuns).toHaveBeenCalledWith(WS, 20);
  });

  it('recent runs exclude skill runs (only agent rows are returned)', async () => {
    const agentRun = runRow({ id: 'ra' });
    const { svc, repo } = setup();
    // The repo query already filters to agents; the service must map exactly what it returns.
    repo.recentAgentRuns.mockResolvedValue([agentRun] as never);
    const res = await svc.dashboard(WS);
    expect(res.recent_runs.map((r) => r.id)).toEqual(['ra']);
    expect(res.recent_runs.every((r) => r.owner_kind === 'agent')).toBe(true);
  });

  it('listActive maps the repository rows', async () => {
    const { svc, repo } = setup();
    repo.listActive.mockResolvedValue([runRow({ id: 'q', status: 'running' })] as never);
    const res = await svc.listActive(WS);
    expect(res.map((r) => r.status)).toEqual(['running']);
    expect(repo.listActive).toHaveBeenCalledWith(WS);
  });
});


describe('EvalQueryService callout and dashboard skills', () => {
  const owner = { kind: 'agent', id: 'a1' } as const;
  const head = runRow({ id: 'h', startedAt: new Date('2026-12-02T10:00:00.000Z'), metrics: metrics({ recall: 0.9 }) });
  const base = runRow({ id: 'b', startedAt: new Date('2026-12-01T10:00:00.000Z'), metrics: metrics({ recall: 0.5 }) });

  it('one full run -> callout null', async () => {
    const { svc, repo } = setup({ runs: [head] });
    repo.latestFull.mockResolvedValue(head as never);
    const res = await svc.overview(WS, owner);
    // an agent with a single full run has nothing to compare: no callout
    expect(res.callout).toBeNull();
  });

  it('two full runs -> moved, ids = overview pair', async () => {
    const { svc, repo } = setup({ runs: [head, base] });
    repo.latestFull.mockResolvedValue(head as never);
    repo.previousComparable.mockResolvedValue(base as never);
    repo.previousFull.mockResolvedValue(base as never);
    const res = await svc.overview(WS, owner);
    // the callout uses the same two runs as the overview deltas and reports the recall move
    expect(res.callout).toMatchObject({ kind: 'moved', head_run_id: 'h', base_run_id: 'b', metric: 'recall', direction: 'up' });
    expect(res.previous_comparable?.id).toBe('b');
  });

  it('skill -> callout null', async () => {
    const { svc, repo } = setup({ runs: [head, base] });
    repo.latestFull.mockResolvedValue(head as never);
    repo.previousComparable.mockResolvedValue(base as never);
    const res = await svc.overview(WS, { kind: 'skill', id: 's1' });
    // skill owners never get a callout and never query previousFull
    expect(res.callout).toBeNull();
    expect(repo.previousFull).not.toHaveBeenCalled();
  });

  it('dashboard skill with subset-only history -> last_run set, last_full null (not "never run")', async () => {
    const { svc, repo } = setup();
    const sub = runRow({ id: 'sub', ownerKind: 'skill', ownerId: 's1', scope: 'subset', hostAgent: { id: 'a1', name: 'Host' } });
    repo.dashboardSkillRows.mockResolvedValue([
      { skill: { id: 's1', name: 'Skill', enabled: true }, casesActive: 2, lastRun: sub, lastFull: undefined },
    ]);
    const res = await svc.dashboard(WS);
    // the row shows a last run but no full paired run yet
    expect(res.skills?.[0]).toMatchObject({ skill_id: 's1', cases_active: 2, host_agent_name: 'Host', last_full: null });
    expect(res.skills?.[0]?.last_run?.id).toBe('sub');
  });

  it('agent table unchanged', async () => {
    const { svc, repo } = setup();
    repo.dashboardAgentRows.mockResolvedValue([
      { agent: { id: 'a1', name: 'Agent', model: 'm1', enabled: true }, casesActive: 2, runs: [] },
    ]);
    const res = await svc.dashboard(WS);
    // agent rows keep their shape; skills is an empty list when none have cases
    expect(res.agents[0]).toMatchObject({ agent_id: 'a1', last_full: null, recall_trend: [], cases_active: 2 });
    expect(res.skills).toEqual([]);
  });
});
