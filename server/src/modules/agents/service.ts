import type { Container } from '../../platform/container.js';
import type {
  Agent,
  AgentSkillLink,
  AgentVersion,
  CiFailOn,
  ModelInfo,
  Provider,
  ReviewStrategy,
} from '@devdigest/shared';
import type { AgentSkillCounts } from '@devdigest/shared/contracts/skills.js';
import { NO_REPO_DATA } from '../../platform/llm-routing.js';
import { NotFoundError, ValidationError } from '../../platform/errors.js';
import type { DbExecutor } from '../../db/client.js';
import { AgentsRepository } from './repository.js';
import { toAgentDto, toAgentVersionDto } from './helpers.js';

/**
 * A2 — agents service. Business logic for the Agents tab + Agent Editor.
 * Provider/model selection uses the LLM adapter's dynamic model list.
 *
 * An Agent = provider + model + system_prompt + linked skills + output_schema +
 * enabled. Config changes are versioned via `agent_versions` (repository).
 */

// Re-exported for backwards compatibility; implementation lives in ./helpers.
export { toAgentDto } from './helpers.js';

export interface CreateAgentInput {
  name: string;
  description?: string;
  provider: Provider;
  model: string;
  system_prompt: string;
  output_schema?: unknown;
  strategy?: ReviewStrategy;
  ci_fail_on?: CiFailOn;
  repo_intel?: boolean;
  enabled?: boolean;
}

export interface UpdateAgentInput {
  name?: string;
  description?: string;
  provider?: Provider;
  model?: string;
  system_prompt?: string;
  output_schema?: unknown;
  strategy?: ReviewStrategy;
  ci_fail_on?: CiFailOn;
  repo_intel?: boolean;
  enabled?: boolean;
}

export class AgentsService {
  private repo: AgentsRepository;

  constructor(private container: Container) {
    this.repo = new AgentsRepository(container.db);
  }

  async list(workspaceId: string): Promise<Agent[]> {
    const rows = await this.repo.list(workspaceId);
    return rows.map(toAgentDto);
  }

  async get(workspaceId: string, id: string): Promise<Agent | undefined> {
    const row = await this.repo.getById(workspaceId, id);
    return row ? toAgentDto(row) : undefined;
  }

  /** Delete an agent (and its versions/skill-links, via cascade). */
  async delete(workspaceId: string, id: string): Promise<boolean> {
    return this.repo.deleteById(workspaceId, id);
  }

  async create(workspaceId: string, input: CreateAgentInput, userId?: string): Promise<Agent> {
    const row = await this.repo.insert({
      workspaceId,
      name: input.name,
      description: input.description,
      provider: input.provider,
      model: input.model,
      systemPrompt: input.system_prompt,
      outputSchema: input.output_schema,
      ...(input.strategy !== undefined ? { strategy: input.strategy } : {}),
      ...(input.ci_fail_on !== undefined ? { ciFailOn: input.ci_fail_on } : {}),
      ...(input.repo_intel !== undefined ? { repoIntel: input.repo_intel } : {}),
      enabled: input.enabled,
      createdBy: userId ?? null,
    });
    return toAgentDto(row);
  }

  async update(
    workspaceId: string,
    id: string,
    patch: UpdateAgentInput,
  ): Promise<Agent | undefined> {
    const row = await this.repo.update(workspaceId, id, {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.provider !== undefined ? { provider: patch.provider } : {}),
      ...(patch.model !== undefined ? { model: patch.model } : {}),
      ...(patch.system_prompt !== undefined ? { systemPrompt: patch.system_prompt } : {}),
      ...(patch.output_schema !== undefined ? { outputSchema: patch.output_schema } : {}),
      ...(patch.strategy !== undefined ? { strategy: patch.strategy } : {}),
      ...(patch.ci_fail_on !== undefined ? { ciFailOn: patch.ci_fail_on } : {}),
      ...(patch.repo_intel !== undefined ? { repoIntel: patch.repo_intel } : {}),
      ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
    });
    return row ? toAgentDto(row) : undefined;
  }

  /**
   * Config history for an agent, newest version first. Workspace-scoped: returns
   * undefined when the agent isn't in this workspace (the route maps that to 404)
   * so version snapshots can't be read across tenants.
   */
  async listVersions(workspaceId: string, agentId: string): Promise<AgentVersion[] | undefined> {
    const agent = await this.repo.getById(workspaceId, agentId);
    if (!agent) return undefined;
    const rows = await this.repo.listVersions(agentId);
    return rows.map(toAgentVersionDto);
  }

  /**
   * A single config snapshot for an agent. Returns undefined when the agent isn't
   * in this workspace OR that version was never recorded (route → 404).
   */
  async getVersion(
    workspaceId: string,
    agentId: string,
    version: number,
  ): Promise<AgentVersion | undefined> {
    const agent = await this.repo.getById(workspaceId, agentId);
    if (!agent) return undefined;
    const row = await this.repo.getVersion(agentId, version);
    return row ? toAgentVersionDto(row) : undefined;
  }

  /**
   * Linked skills for an agent as AgentSkillLink[] (link order). Throws
   * NotFoundError when the agent is not in this workspace.
   */
  async skillLinks(workspaceId: string, agentId: string): Promise<AgentSkillLink[]> {
    await this.requireAgent(workspaceId, agentId);
    return this.linksOf(agentId);
  }

  /** Linked-skill count per agent of the workspace (agent tiles). */
  async skillCounts(workspaceId: string): Promise<AgentSkillCounts> {
    const rows = await this.repo.skillCounts(workspaceId);
    return Object.fromEntries(rows.map((r) => [r.agentId, r.count]));
  }

  /**
   * Replace the agent's linked skills with `skillIds`, in that order (R4).
   * Every id must be a skill of this workspace (else NotFoundError). The
   * delete + insert run in ONE transaction, so a failure keeps the old links.
   */
  async setSkills(
    workspaceId: string,
    agentId: string,
    skillIds: string[],
  ): Promise<AgentSkillLink[]> {
    await this.requireAgent(workspaceId, agentId);
    if (new Set(skillIds).size !== skillIds.length) {
      throw new ValidationError('skill_ids contains duplicates');
    }
    const links = await this.container.db.transaction(async (tx) => {
      await this.repo.lockAgent(agentId, tx);
      await this.requireSkillsInWorkspace(workspaceId, skillIds, tx);
      await this.repo.setSkills(agentId, skillIds, tx);
      return this.repo.linkedSkills(agentId, tx);
    });
    return links.map((l) => ({ agent_id: agentId, skill_id: l.skill.id, order: l.order }));
  }

  /**
   * Link a single skill (append or set order) — additive to existing links.
   * One transaction with the agent row locked: concurrent link calls cannot read the
   * same `existing.length` and save duplicate orders, and a skill deleted mid-way is a 404.
   */
  async linkSkill(
    workspaceId: string,
    agentId: string,
    skillId: string,
    order?: number,
  ): Promise<AgentSkillLink[]> {
    await this.requireAgent(workspaceId, agentId);
    const links = await this.container.db.transaction(async (tx) => {
      await this.repo.lockAgent(agentId, tx);
      await this.requireSkillsInWorkspace(workspaceId, [skillId], tx);
      const existing = await this.repo.linkedSkills(agentId, tx);
      const resolvedOrder = order ?? existing.length;
      await this.repo.linkSkill(agentId, skillId, resolvedOrder, tx);
      return this.repo.linkedSkills(agentId, tx);
    });
    return links.map((l) => ({ agent_id: agentId, skill_id: l.skill.id, order: l.order }));
  }

  private async linksOf(agentId: string): Promise<AgentSkillLink[]> {
    const links = await this.repo.linkedSkills(agentId);
    return links.map((l) => ({ agent_id: agentId, skill_id: l.skill.id, order: l.order }));
  }

  private async requireAgent(workspaceId: string, agentId: string): Promise<void> {
    const agent = await this.repo.getById(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
  }

  /** R4 — a skill from another workspace (or a missing one) is "not found". */
  private async requireSkillsInWorkspace(
    workspaceId: string,
    skillIds: string[],
    exec?: DbExecutor,
  ): Promise<void> {
    const found = await this.repo.skillIdsInWorkspace(workspaceId, skillIds, exec);
    if (found.length !== new Set(skillIds).size) throw new NotFoundError('Skill not found');
  }

  /**
   * Dynamic model list from the provider adapter's /models. Degrades gracefully
   * to [] if the provider key is not configured (the editor still renders).
   */
  async listModels(provider: Provider): Promise<ModelInfo[]> {
    try {
      const llm = await this.container.llm(provider, NO_REPO_DATA);
      return await llm.listModels();
    } catch {
      return [];
    }
  }
}
