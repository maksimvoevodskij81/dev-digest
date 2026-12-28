import type {
  AttributedFinding,
  MultiRun,
  MultiRunFindings,
  MultiRunLatest,
  PullFindingGroups,
  RunEstimate,
} from '@devdigest/shared/contracts/multi-agent.js';
import { MULTI_AGENT_CONCURRENCY, MULTI_AGENT_MAX_AGENTS } from '@devdigest/shared/contracts/multi-agent.js';
import type { Container } from '../../platform/container.js';
import { NotFoundError, ValidationError } from '../../platform/errors.js';
import { findingRowToDto } from '../reviews/helpers.js';
import { ESTIMATE_SAMPLE } from './constants.js';
import { groupFindings, groupPullFindings, type Reported } from './grouping.js';
import { selectLatestReviews } from '../smart-diff/helpers.js';
import {
  deriveMultiRunStatus,
  estimateRun,
  toAttribution,
  toMultiRunRuns,
} from './helpers.js';
import { MultiAgentRepository, type MultiRunRow } from './repository.js';

export class MultiAgentService {
  private repo: MultiAgentRepository;

  constructor(private container: Container) {
    this.repo = new MultiAgentRepository(container.db);
  }

  private async build(workspaceId: string, row: MultiRunRow): Promise<MultiRun> {
    const [rows, names] = await Promise.all([
      this.repo.runsForMultiRun(workspaceId, row.id),
      this.repo.agentNames(workspaceId, row.agentIds),
    ]);
    const runs = toMultiRunRuns(row.agentIds, rows, names);
    return {
      id: row.id,
      pr_id: row.prId,
      ran_at: row.ranAt.toISOString(),
      status: deriveMultiRunStatus(runs),
      runs,
    };
  }

  async get(workspaceId: string, id: string): Promise<MultiRun> {
    const row = await this.repo.getMultiRun(workspaceId, id);
    if (!row) throw new NotFoundError('Multi-run not found');
    return this.build(workspaceId, row);
  }

  async latest(workspaceId: string, prId: string): Promise<MultiRunLatest> {
    const row = await this.repo.latestForPr(workspaceId, prId);
    return { multi_run: row ? await this.build(workspaceId, row) : null };
  }

  async findings(workspaceId: string, id: string): Promise<MultiRunFindings> {
    const multi = await this.get(workspaceId, id);
    const runIds = multi.runs.flatMap((r) => (r.run_id ? [r.run_id] : []));
    const rows = await this.repo.findingsForRuns(workspaceId, runIds);
    const nameByRun = new Map(multi.runs.map((r) => [r.run_id, r.agent_name]));
    const findings: AttributedFinding[] = rows.map(({ finding, run }) => ({
      attribution: toAttribution(finding.id, finding.reviewId, run, nameByRun.get(run.id) ?? null),
      finding: findingRowToDto(finding),
    }));
    return { findings, groups: groupFindings(findings, multi.runs) };
  }

  /** Findings of one pull request seen by 2+ reporters. DB only, no model call. */
  async pullGroups(workspaceId: string, prId: string): Promise<PullFindingGroups> {
    const reviewRepo = this.container.reviewRepo;
    if (!(await reviewRepo.getPull(workspaceId, prId))) throw new NotFoundError('Pull request not found');
    const rows = await reviewRepo.reviewsForPull(prId);
    // Same selection as the page: newest review per agent plus every external review.
    const agentRows = selectLatestReviews(rows);
    const names = await this.repo.agentNames(
      workspaceId,
      agentRows.flatMap((r) => (r.review.agentId ? [r.review.agentId] : [])),
    );
    const items: Reported[] = [
      ...agentRows.flatMap(({ review, findings }) =>
        findings.map((f) => ({
          finding: findingRowToDto(f),
          reporter: {
            key: `devdigest:${review.agentId ?? review.id}`,
            source: 'devdigest',
            name: (review.agentId && names[review.agentId]) || 'Deleted agent',
          },
        })),
      ),
      ...rows
        .filter((r) => (r.review.source ?? 'devdigest') !== 'devdigest')
        .flatMap(({ review, findings }) =>
          findings
            // a comment deleted on GitHub that nobody decided on is hidden on the page
            .filter((f) => !(f.deletedOnGithub && !f.acceptedAt && !f.dismissedAt))
            .map((f) => {
              const name = f.author ?? review.source;
              return { finding: findingRowToDto(f), reporter: { key: `${review.source}:${name}`, source: review.source, name } };
            }),
        ),
    ];
    return { groups: groupPullFindings(items) };
  }

  async estimate(workspaceId: string, agentIds: string[]): Promise<RunEstimate> {
    if (agentIds.length > MULTI_AGENT_MAX_AGENTS) {
      throw new ValidationError(`At most ${MULTI_AGENT_MAX_AGENTS} agents`);
    }
    const names = await this.repo.agentNames(workspaceId, agentIds);
    if (agentIds.some((id) => !(id in names))) throw new ValidationError('Unknown agent id');
    const samples = await this.repo.estimateSamples(workspaceId, agentIds, ESTIMATE_SAMPLE);
    return estimateRun(agentIds, samples, MULTI_AGENT_CONCURRENCY);
  }
}
