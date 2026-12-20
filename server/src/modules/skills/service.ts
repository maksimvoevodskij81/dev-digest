import type { Skill } from '@devdigest/shared';
import type { FindingSkillDraft } from '@devdigest/shared/contracts/external-findings.js';
import type {
  SkillCreateInput,
  SkillImportPreview,
  SkillImportRequest,
  SkillListItem,
  SkillUpdateInput,
  SkillVersion,
} from '@devdigest/shared/contracts/skills.js';
import type { Container } from '../../platform/container.js';
import { AppError, NotFoundError, ValidationError } from '../../platform/errors.js';
import type { DbExecutor } from '../../db/client.js';
import { isUniqueViolation } from '../../platform/db-errors.js';
import type { SkillsRepository } from './repository.js';
import { INITIAL_SKILL_VERSION } from './constants.js';
import {
  buildFindingSkillDraft,
  buildImportPreview,
  findingChangeNote,
  nextVersion,
  toSkillDto,
  toSkillListItem,
  toSkillVersionDto,
} from './helpers.js';

/**
 * Skills use cases (spec §3 R1–R7). Every method is workspace-scoped. Writes
 * that touch `skills` and `skill_versions` together run in one transaction
 * opened here and passed down to the repository.
 */
export class SkillsService {
  private repo: SkillsRepository;

  constructor(private container: Container) {
    this.repo = container.skillsRepo;
  }

  async list(workspaceId: string): Promise<SkillListItem[]> {
    const rows = await this.repo.listWithAgentCount(workspaceId);
    return rows.map((r) => toSkillListItem(r.skill, r.agentCount));
  }

  async get(workspaceId: string, id: string): Promise<Skill> {
    const row = await this.repo.getById(workspaceId, id);
    if (!row) throw new NotFoundError('Skill not found');
    return toSkillDto(row);
  }

  /** R2 — a new skill starts at v1 with its first `skill_versions` row. */
  async create(workspaceId: string, input: SkillCreateInput): Promise<Skill> {
    const row = await this.container.db.transaction(async (tx) => {
      // W8: the unique index skills(workspace_id, name) is the real guard; this
      // pre-check only gives the friendly message in the common case.
      await this.assertNameFree(workspaceId, input.name, undefined, tx);
      const skill = await this.repo.insert(
        {
          workspaceId,
          name: input.name,
          description: input.description ?? '',
          type: input.type,
          source: input.source ?? 'manual',
          body: input.body,
          enabled: input.enabled ?? true,
          version: INITIAL_SKILL_VERSION,
        },
        tx,
      );
      await this.repo.insertVersion(skill.id, INITIAL_SKILL_VERSION, skill.body, tx);
      return skill;
    }).catch((err: unknown) => rethrowNameClash(err, input.name));
    return toSkillDto(row);
  }

  /** R2 — a changed body bumps the version; metadata-only keeps it. */
  async update(workspaceId: string, id: string, patch: SkillUpdateInput): Promise<Skill> {
    const row = await this.container.db.transaction(async (tx) => {
      const existing = await this.repo.getForUpdate(workspaceId, id, tx);
      if (!existing) throw new NotFoundError('Skill not found');
      if (patch.expected_version !== undefined && patch.expected_version !== existing.version) {
        throw new AppError(
          'skill_version_conflict',
          `Skill is on version ${existing.version}, not ${patch.expected_version}`,
          409,
          { current_version: existing.version, expected_version: patch.expected_version },
        );
      }
      if (patch.name !== undefined && patch.name !== existing.name) {
        await this.assertNameFree(workspaceId, patch.name, id, tx);
      }
      const { bodyChanged, version } = nextVersion(existing, patch);
      // from_finding only counts when the body changes; unknown finding -> 404, nothing written.
      let origin: { changeNote: string; sourceFindingId: string } | undefined;
      if (bodyChanged && patch.from_finding) {
        const finding = await this.repo.getFindingInWorkspace(
          workspaceId,
          patch.from_finding.finding_id,
          tx,
        );
        if (!finding) throw new NotFoundError('Finding not found');
        origin = { changeNote: findingChangeNote(finding), sourceFindingId: finding.id };
      }
      const set = {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        ...(patch.type !== undefined ? { type: patch.type } : {}),
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        ...(bodyChanged ? { body: patch.body!, version } : {}),
      };
      // Nothing to write (e.g. only expected_version): an empty .set({}) would be a SQL error.
      if (Object.keys(set).length === 0) return existing;
      const updated = await this.repo.update(workspaceId, id, set, tx);
      if (bodyChanged) await this.repo.insertVersion(id, version, patch.body!, tx, origin);
      return updated ?? existing;
    }).catch((err: unknown) => rethrowNameClash(err, patch.name ?? ''));
    return toSkillDto(row);
  }

  /** AC-71 — text to add to a skill, built from a finding. Writes nothing. */
  async findingDraft(workspaceId: string, findingId: string): Promise<FindingSkillDraft> {
    const f = await this.repo.getFindingInWorkspace(workspaceId, findingId);
    if (!f) throw new NotFoundError('Finding not found');
    const { text, change_note } = buildFindingSkillDraft({
      id: f.id,
      title: f.title,
      rationale: f.rationale,
      file: f.file,
      startLine: f.startLine,
      source: f.source,
      htmlUrl: f.htmlUrl,
    });
    return { finding_id: f.id, source: f.source, text, change_note };
  }

  /** R6 — links and versions go with it (FK cascade). */
  async delete(workspaceId: string, id: string): Promise<void> {
    const ok = await this.repo.deleteById(workspaceId, id);
    if (!ok) throw new NotFoundError('Skill not found');
  }

  /** Body history, newest first; `current` marks the version the skill is on. */
  async versions(workspaceId: string, id: string): Promise<SkillVersion[]> {
    const skill = await this.repo.getById(workspaceId, id);
    if (!skill) throw new NotFoundError('Skill not found');
    const rows = await this.repo.listVersions(id);
    return rows.map((r) => toSkillVersionDto(r, skill.version));
  }

  /**
   * R3 — the body of `version` becomes the current body as a NEW version
   * (history is never rewritten). Restoring a body identical to the current
   * one is a no-op (same rule as R2: unchanged body, unchanged version).
   */
  async restore(workspaceId: string, id: string, version: number): Promise<Skill> {
    const row = await this.container.db.transaction(async (tx) => {
      const existing = await this.repo.getForUpdate(workspaceId, id, tx);
      if (!existing) throw new NotFoundError('Skill not found');
      const old = await this.repo.getVersion(id, version, tx);
      if (!old) throw new NotFoundError(`Version ${version} not found`);
      const next = nextVersion(existing, { body: old.body });
      if (!next.bodyChanged) return existing;
      const updated = await this.repo.update(
        workspaceId,
        id,
        { body: old.body, version: next.version },
        tx,
      );
      await this.repo.insertVersion(id, next.version, old.body, tx);
      return updated ?? existing;
    });
    return toSkillDto(row);
  }

  /** R7 — parse an upload into a preview. Nothing is written. */
  previewImport(req: SkillImportRequest): SkillImportPreview {
    return buildImportPreview(req.filename, req.content_base64);
  }

  private async assertNameFree(
    workspaceId: string,
    name: string,
    exceptId: string | undefined,
    exec: DbExecutor,
  ): Promise<void> {
    const clash = await this.repo.getByName(workspaceId, name, exec);
    if (clash && clash.id !== exceptId) {
      throw new ValidationError(`A skill named "${name}" already exists`);
    }
  }
}

/** W8 / D1 — a concurrent insert/rename hit skills_ws_name_uq (pg 23505). */
function rethrowNameClash(err: unknown, name: string): never {
  if (isUniqueViolation(err)) throw new ValidationError(`A skill named "${name}" already exists`);
  throw err;
}
