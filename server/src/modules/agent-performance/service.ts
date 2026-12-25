import type { AgentPerf, AgentPerfQuery } from '@devdigest/shared/contracts/productionize.js';
import type { Container } from '../../platform/container.js';
import { NotFoundError, ValidationError } from '../../platform/errors.js';
import { DEFAULT_PERIOD_DAYS } from './constants.js';
import { buildAgentPerf } from './helpers.js';
import { AgentPerformanceRepository } from './repository.js';

const DAY_MS = 86_400_000;

export class AgentPerformanceService {
  private repo: AgentPerformanceRepository;

  constructor(container: Container) {
    this.repo = new AgentPerformanceRepository(container.db);
  }

  async get(workspaceId: string, q: AgentPerfQuery, now = new Date()): Promise<AgentPerf> {
    // one bound given: the other is derived (from -> to = now, to -> from = to - 30 days)
    const to = q.to ? new Date(q.to) : now;
    const from = q.from ? new Date(q.from) : new Date(to.getTime() - DEFAULT_PERIOD_DAYS * DAY_MS);
    if (!(from < to)) throw new ValidationError('"from" must be before "to"');

    const agents = await this.repo.listAgents(workspaceId, q.agent_id);
    if (q.agent_id && agents.length === 0) throw new NotFoundError('Agent not found');

    const period = { from, to };
    const [runStats, findingStats, trends, costByModel] = await Promise.all([
      this.repo.runStats(workspaceId, period, q.agent_id),
      this.repo.findingStats(workspaceId, period, q.agent_id),
      this.repo.trends(workspaceId, period, q.agent_id),
      this.repo.costByModel(workspaceId, period, q.agent_id),
    ]);
    return buildAgentPerf({ agents, runStats, findingStats, trends, costByModel, period });
  }
}
