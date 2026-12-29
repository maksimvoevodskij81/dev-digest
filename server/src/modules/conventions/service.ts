import { readdir, stat } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import type { Skill } from '@devdigest/shared';
import {
  ConventionExtraction,
  type Convention,
  type ConventionList,
  type ConventionPatch,
  type ConventionSkillDraft,
  type ConventionSkillMode,
  type ConventionSkillsCreate,
} from '@devdigest/shared/contracts/conventions.js';
import type { Container } from '../../platform/container.js';
import { AppError, ExternalServiceError, NotFoundError, ValidationError } from '../../platform/errors.js';
import { readContainedFile } from '../../platform/contained-read.js';
import { isUniqueViolation } from '../../platform/db-errors.js';
import { routeOf } from '../../platform/llm-routing.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { nextVersion, toSkillDto } from '../skills/helpers.js';
import { INITIAL_SKILL_VERSION } from '../skills/constants.js';
import { ConventionsRepository, type ConventionRepoRow } from './repository.js';
import {
  CONVENTION_MAX_CONFIG_FILES,
  CONVENTION_SAMPLE_COUNT,
  CSHARP_SKIP_PATH,
  EXTRACTION_SCHEMA_NAME,
  EXTRACTION_TIMEOUT_MS,
  IGNORED_DIRS,
  SAMPLE_MAX_BYTES,
} from './constants.js';
import {
  applyEvidenceGate,
  buildExtractionMessages,
  buildSkillDrafts,
  dedupeCandidates,
  isConventionConfigFile,
  normalizeRelPath,
  toConventionDto,
  toConventionList,
  truncateSample,
  type SampledFile,
} from './helpers.js';

/**
 * Conventions Extractor use cases (spec docs/lab2/conventions-spec.md §3–4).
 *  - sampling is code only (C2) — no model call;
 *  - ONE structured model call per scan (C3);
 *  - evidence gate in code before the DB (C4);
 *  - re-scan replaces only pending rows, in one transaction (C6);
 *  - accepted conventions → `repo-conventions` skill(s) with versioning (C8/C8b).
 */
export class ConventionsService {
  private repo: ConventionsRepository;

  constructor(
    private container: Container,
    repo?: ConventionsRepository,
  ) {
    this.repo = repo ?? new ConventionsRepository(container.db);
  }

  async list(workspaceId: string, repoId: string): Promise<ConventionList> {
    await this.requireRepo(workspaceId, repoId);
    const [rows, scan] = await Promise.all([
      this.repo.listByRepo(workspaceId, repoId),
      this.repo.getScan(workspaceId, repoId),
    ]);
    return toConventionList(rows, scan);
  }

  /**
   * C2 — the files a scan sends to the model: lint/TS/format configs at the
   * root and in first-level dirs + the top-N ranked sources from repo-intel.
   * The rank of C# files follows usage, so it favours DTOs and tests: C# files are picked from the clone instead.
   * Pure code: never calls a model.
   */
  async sampleFiles(workspaceId: string, repoId: string): Promise<{ repo: ConventionRepoRow; files: SampledFile[] }> {
    const repo = await this.requireRepo(workspaceId, repoId);
    if (!repo.clonePath) throw new ValidationError('Repository is not cloned yet');
    const ranked = (await this.container.repoIntel.getConventionSamples(repoId, CONVENTION_SAMPLE_COUNT)).filter((p) => !/\.cs$/i.test(p));
    const csharp = await listCSharpFiles(repo.clonePath, CONVENTION_SAMPLE_COUNT - ranked.length);
    const sources = [...ranked, ...csharp];
    if (sources.length === 0) {
      throw new ValidationError('Repository is not indexed yet, or it has no TypeScript, JavaScript or C# files');
    }

    const configs = await listConfigFiles(repo.clonePath);
    const paths = [...new Set([...configs, ...sources.map(normalizeRelPath)])];
    const files: SampledFile[] = [];
    for (const path of paths) {
      const content = await readContainedFile(repo.clonePath, path);
      if (content === null || content.trim() === '') continue;
      const { text, truncated } = truncateSample(content);
      files.push({ path, content, excerpt: text, truncated });
    }
    if (files.length === 0) throw new ValidationError('No readable files to sample in the clone');
    return { repo, files };
  }

  /** C2 → C3 → C4 → C6 (one tx) → scan upsert → the fresh list. */
  async extract(
    workspaceId: string,
    repoId: string,
    log?: { warn: (obj: object, msg: string) => void },
  ): Promise<ConventionList> {
    const { repo, files } = await this.sampleFiles(workspaceId, repoId);
    const choice = await resolveFeatureModel(this.container, workspaceId, 'conventions');

    // Provider resolution (missing key, unknown provider, work-profile guard) keeps its own error/status.
    // Review tier: a work repo gets the work review model (AC-14 owner decision).
    const llm = await this.container.llm(choice.provider, {
      workspaceId,
      repos: [{ owner: repo.owner, fullName: repo.fullName }],
      model: choice.model,
      tier: 'review',
    });
    const route = routeOf(llm);
    const model = route?.model ?? choice.model;
    const modelLabel = `${route?.provider ?? choice.provider}/${model}`;
    let candidates: ConventionExtraction['candidates'];
    try {
      const res = await llm.completeStructured({
        model,
        schema: ConventionExtraction,
        schemaName: EXTRACTION_SCHEMA_NAME,
        messages: buildExtractionMessages(repo.fullName, files),
        timeoutMs: EXTRACTION_TIMEOUT_MS,
      });
      candidates = res.data.candidates;
    } catch (err) {
      // Raw provider/SDK text can carry request ids, account hints or bodies — log it,
      // return a fixed message (security: no upstream error passthrough).
      if (err instanceof AppError) throw err;
      log?.warn({ err, model: modelLabel }, 'convention extraction: model call failed');
      throw new ExternalServiceError(
        `Convention extraction failed (${modelLabel}) — the model call did not return a valid result. Try again or pick another model in Settings → Models.`,
      );
    }

    const { kept, dropped } = applyEvidenceGate(candidates, files);

    await this.container.db.transaction(async (tx) => {
      // Serialise concurrent scans of the same repo (C6 dedupe must see committed rows).
      await this.repo.lockRepoForScan(repoId, tx);
      const reviewed = await this.repo.listByStatus(workspaceId, repoId, ['accepted', 'rejected'], tx);
      await this.repo.deletePending(workspaceId, repoId, tx);
      const fresh = dedupeCandidates(
        kept,
        reviewed.map((r) => r.rule),
      );
      await this.repo.insertMany(
        fresh.map((c) => ({ workspaceId, repoId, ...c })),
        tx,
      );
      await this.repo.upsertScan(
        {
          repoId,
          workspaceId,
          sampleCount: files.length,
          keptCount: kept.length,
          droppedCount: dropped,
          model: modelLabel,
        },
        tx,
      );
    });

    return this.list(workspaceId, repoId);
  }

  /** C5 / C7 — accept / reject / edit rule; `accepted` kept in sync for legacy readers. */
  async patch(workspaceId: string, id: string, patch: ConventionPatch): Promise<Convention> {
    const row = await this.repo.update(workspaceId, id, {
      ...(patch.rule !== undefined ? { rule: patch.rule } : {}),
      ...(patch.status !== undefined ? { status: patch.status, accepted: patch.status === 'accepted' } : {}),
      updatedAt: new Date(),
    });
    if (!row) throw new NotFoundError('Convention not found');
    return toConventionDto(row);
  }

  /** C8 / C8b — drafts from accepted conventions only. */
  async skillDrafts(
    workspaceId: string,
    repoId: string,
    mode: ConventionSkillMode,
  ): Promise<ConventionSkillDraft[]> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const rows = await this.repo.listByStatus(workspaceId, repoId, ['accepted']);
    const drafts = buildSkillDrafts(mode, repo, rows.map(toConventionDto));
    if (drafts.length === 0) {
      throw new ValidationError('Accept at least one convention before creating a skill');
    }
    return drafts;
  }

  /**
   * C8 — save the user-edited drafts in ONE transaction: a new skill (type
   * convention, source extracted, v1) or, when the name exists, a new version.
   */
  async createSkills(workspaceId: string, repoId: string, input: ConventionSkillsCreate): Promise<Skill[]> {
    await this.requireRepo(workspaceId, repoId);
    const names = input.skills.map((s) => s.name);
    const dup = names.find((n, i) => names.indexOf(n) !== i);
    if (dup) throw new ValidationError(`Skill name "${dup}" appears more than once`);

    const skills = this.container.skillsRepo;
    try {
      const rows = await this.container.db.transaction(async (tx) => {
        const out = [];
        for (const draft of input.skills) {
          const found = await skills.getByName(workspaceId, draft.name, tx);
          const existing = found ? await skills.getForUpdate(workspaceId, found.id, tx) : undefined;
          // Only an extracted convention skill may get a new version from here — never
          // silently overwrite a user-authored or imported skill that happens to share the name.
          if (existing && (existing.type !== 'convention' || existing.source !== 'extracted')) {
            throw new ValidationError(
              `A ${existing.type} skill named "${draft.name}" already exists — pick another name`,
            );
          }
          if (!existing) {
            const created = await skills.insert(
              {
                workspaceId,
                name: draft.name,
                description: draft.description,
                type: 'convention',
                source: 'extracted',
                body: draft.body,
                enabled: true,
                version: INITIAL_SKILL_VERSION,
              },
              tx,
            );
            await skills.insertVersion(created.id, INITIAL_SKILL_VERSION, created.body, tx);
            out.push(created);
            continue;
          }
          const { bodyChanged, version } = nextVersion(existing, { body: draft.body });
          const updated = await skills.update(
            workspaceId,
            existing.id,
            { description: draft.description, ...(bodyChanged ? { body: draft.body, version } : {}) },
            tx,
          );
          if (bodyChanged) await skills.insertVersion(existing.id, version, draft.body, tx);
          out.push(updated ?? existing);
        }
        return out;
      });
      return rows.map(toSkillDto);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ValidationError('A skill with this name was created concurrently; try again');
      }
      throw err;
    }
  }

  private async requireRepo(workspaceId: string, repoId: string): Promise<ConventionRepoRow> {
    const repo = await this.repo.getRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    return repo;
  }
}

/**
 * C2 — config files at the clone root and in its first-level directories
 * (regular files only; dot-dirs, node_modules & build output skipped).
 * Paths are POSIX, repo-relative; contents are read later via readContainedFile.
 */
export async function listConfigFiles(cloneRoot: string): Promise<string[]> {
  const out: string[] = [];
  const scan = async (rel: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(rel ? join(cloneRoot, rel) : cloneRoot, { withFileTypes: true });
    } catch {
      return;
    }
    const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
    for (const e of sorted) {
      if (e.isFile() && isConventionConfigFile(e.name)) out.push(rel ? `${rel}/${e.name}` : e.name);
    }
    if (!rel) {
      for (const e of sorted) {
        if (e.isDirectory() && !e.name.startsWith('.') && !IGNORED_DIRS.has(e.name)) await scan(e.name);
      }
    }
  };
  await scan('');
  return out.slice(0, CONVENTION_MAX_CONFIG_FILES);
}

/**
 * C2 — up to `count` C# files, spread over the folders: one file per folder and
 * round, folders with the most files first. Inside a folder the longest file
 * that fits into a sample uncut goes first. Symlinks are skipped.
 */
export async function listCSharpFiles(cloneRoot: string, count: number): Promise<string[]> {
  if (count <= 0) return [];
  const byDir = new Map<string, { path: string; size: number }[]>();
  // An unreadable or deleted clone gives no files; the caller reports that.
  for (const e of await readdir(cloneRoot, { recursive: true, withFileTypes: true }).catch(() => [])) {
    if (!e.isFile() || !/\.cs$/i.test(e.name)) continue;
    const full = join(e.parentPath, e.name);
    const path = normalizeRelPath(relative(cloneRoot, full));
    if (CSHARP_SKIP_PATH.test(path)) continue;
    const { size } = await stat(full);
    const dir = dirname(path);
    if (!byDir.has(dir)) byDir.set(dir, []);
    byDir.get(dir)!.push({ path, size: size <= SAMPLE_MAX_BYTES ? size : 0 });
  }
  const dirs = [...byDir.values()].sort((a, b) => b.length - a.length || a[0]!.path.localeCompare(b[0]!.path));
  for (const files of dirs) files.sort((a, b) => b.size - a.size || a.path.localeCompare(b.path));
  // Round = position inside its folder; the sort is stable, so folder order holds within a round.
  return dirs
    .flatMap((files) => files.map(({ path }, round) => ({ path, round })))
    .sort((a, b) => a.round - b.round)
    .slice(0, count)
    .map(({ path }) => path);
}
