import type {
  CiExportPreview,
  CiExportRequest,
  CiExportResult,
  CiInstallationDetail,
} from '@devdigest/shared/contracts/ci-export.js';
import type { CiFile } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import type { AgentRow } from '../../db/rows.js';
import { AppError, ExternalServiceError, NotFoundError, ValidationError } from '../../platform/errors.js';
import { CI_BRANCH, RUNNER_PATH, agentManifestPath, checkName, workflowPath } from './constants.js';
import { zipFiles, buildFiles } from './bundle.js';
import { manifestHash, manifestYaml, slugify, toAgentManifest } from './manifest.js';
import { renderWorkflow } from './workflow.js';
import { nextWorkflowVersion, toInstallationDto, workflowHash } from './helpers.js';
import { CiInstallationsRepository } from './installations-repository.js';
import { readRunnerBundle } from './runner-bundle.js';

interface Prepared {
  agent: AgentRow;
  repoFullName: string;
  repoRef: { owner: string; name: string };
  slug: string;
  manifestPath: string;
  manifestYaml: string;
  manifestHash: string;
  skills: { name: string; content: string }[];
  workflowPath: string;
  defaultWorkflow: string;
  runnerJs: string;
}

/** The runner is ~1.5 MB: responses carry this line instead; the real bytes go to GitHub / the zip only. */
const runnerPlaceholder = (bytes: number) => `// runner bundle (${bytes} bytes) is omitted from this response\n`;

export class CiExportService {
  private repo: CiInstallationsRepository;

  constructor(
    private container: Container,
    private readBundle: () => Promise<string> = readRunnerBundle,
  ) {
    this.repo = new CiInstallationsRepository(container.db);
  }

  /** No GitHub call (NF-1). */
  async preview(workspaceId: string, agentId: string, input: CiExportRequest): Promise<CiExportPreview> {
    const p = await this.prepare(workspaceId, agentId, input);
    const files = this.files(p, p.defaultWorkflow);
    return {
      files: this.forResponse(files, p.runnerJs),
      workflow_path: p.workflowPath,
      check_name: checkName(p.slug),
      manifest_hash: p.manifestHash,
      runner_bytes: Buffer.byteLength(p.runnerJs, 'utf8'),
    };
  }

  async export(workspaceId: string, agentId: string, input: CiExportRequest): Promise<CiExportResult> {
    const p = await this.prepare(workspaceId, agentId, input);
    const workflowText = input.workflow_text ?? p.defaultWorkflow;
    if (!workflowText.trim()) {
      throw new ValidationError('"workflow_text" must not be empty', { field: 'workflow_text' });
    }
    const files = this.files(p, workflowText);
    const existing = await this.repo.getByKey(workspaceId, agentId, p.repoFullName, 'gha');

    let prUrl: string | null = null;
    let repositoryId: number | null = null;
    let zipBase64: string | null = null;

    if (input.action === 'files') {
      // No GitHub call: keep what an earlier PR export stored (AC-16).
      prUrl = existing?.prUrl ?? null;
      repositoryId = existing?.repositoryId ?? null;
      zipBase64 = Buffer.from(zipFiles(files)).toString('base64');
    } else {
      // Everything that can fail predictably (token, repo id) runs before the first write.
      const github = await this.container.github(p.repoRef.owner);
      const actions = await this.container.githubActions(p.repoRef.owner);
      const { id } = await this.gh('reading the repository', () => actions.getRepository(p.repoRef));
      repositoryId = id;
      await this.gh('committing the files', () =>
        github.commitFiles(p.repoRef, {
          branch: CI_BRANCH,
          base: input.base,
          message: `chore: add DevDigest CI agent ${p.slug}`,
          files: files.map(({ path, contents }) => ({ path, contents })),
        }),
      );
      const open = await this.gh('looking for an open pull request', () => github.findOpenPr(p.repoRef, CI_BRANCH));
      prUrl = (
        open ??
        (await this.gh('opening the pull request', () =>
          github.openPullRequest(p.repoRef, {
            title: `Add DevDigest CI agent: ${p.agent.name}`,
            head: CI_BRANCH,
            base: input.base,
            body: `Adds the DevDigest agent "${p.agent.name}" as a GitHub Actions workflow (\`${p.workflowPath}\`).`,
          }),
        ))
      ).url;
    }

    const hash = workflowHash(workflowText);
    const row = await this.repo.upsertInstallation({
      workspaceId,
      agentId,
      repo: p.repoFullName,
      targetType: 'gha',
      postAs: input.post_as,
      triggers: input.triggers,
      base: input.base,
      branch: CI_BRANCH,
      prUrl,
      workflowPath: p.workflowPath,
      checkName: checkName(p.slug),
      workflowVersion: nextWorkflowVersion(existing, hash),
      workflowHash: hash,
      manifestHash: p.manifestHash,
      repositoryId,
    });

    return {
      installation: toInstallationDto(row, p.manifestHash),
      files: this.forResponse(files, p.runnerJs),
      pr_url: prUrl,
      zip_base64: zipBase64,
    };
  }

  async installations(workspaceId: string, agentId: string): Promise<CiInstallationDetail[]> {
    const agent = await this.getAgent(workspaceId, agentId);
    const rows = await this.repo.listByAgent(workspaceId, agentId);
    if (rows.length === 0) return [];
    let current: string | undefined;
    try {
      current = (await this.manifestFor(agent)).hash;
    } catch {
      current = undefined; // an agent that cannot be exported now is not flagged
    }
    return rows.map((r) => toInstallationDto(r, current));
  }

  // ---- internals ----------------------------------------------------------

  private async getAgent(workspaceId: string, agentId: string): Promise<AgentRow> {
    const agent = await this.container.agentsRepo.getById(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    return agent;
  }

  /** Same skill set a local review uses: linked AND enabled, in link order. */
  private async manifestFor(agent: AgentRow) {
    const linked = await this.container.agentsRepo.linkedSkills(agent.id);
    const skills = linked.filter((l) => l.skill.enabled).map((l) => ({ name: l.skill.name, content: l.skill.body }));
    const yaml = manifestYaml(toAgentManifest(agent, skills.map((s) => s.name)));
    return { skills, yaml, hash: manifestHash(yaml) };
  }

  /** All validation, DB reads and the bundle read. Makes no GitHub call. */
  private async prepare(workspaceId: string, agentId: string, input: CiExportRequest): Promise<Prepared> {
    const agent = await this.getAgent(workspaceId, agentId);
    const repoRow = await this.repo.getWorkspaceRepo(workspaceId, input.repo);
    if (!repoRow) throw new NotFoundError('Repository not found');
    if (input.target !== 'gha') throw new ValidationError('Not available yet', { field: 'target' });
    if (input.base === CI_BRANCH) {
      throw new ValidationError(`"base" must not be the export branch "${CI_BRANCH}"`, { field: 'base' });
    }

    // The CI runner only has an OpenRouter client, so any other agent would fail on every PR.
    if (agent.provider !== 'openrouter') {
      throw new ValidationError(
        `CI runs work only with OpenRouter. This agent uses ${agent.provider}. Change its provider in the Config tab.`,
        { field: 'provider' },
      );
    }

    // Work repos never go to OpenRouter CI (AC-20): refuse before the clash read, the bundle read and every write.
    const wp = this.container.workProfile;
    if (!wp.classify) throw new Error('workProfile.classify is not available');
    const cls = await wp.classify(workspaceId, [
      {
        owner: repoRow.owner,
        fullName: repoRow.fullName,
        forkParentOwner: repoRow.forkParentOwner,
        forkCheck: repoRow.forkCheck,
      },
    ]);
    if (cls.profile === 'work') {
      throw new ValidationError(
        `CI runs use OpenRouter and are not allowed for work repos (${repoRow.fullName})`,
        { code: 'work_repo' },
      );
    }
    const slug = slugify(agent.name, 'name');
    const wfPath = workflowPath(slug);
    const clash = await this.repo.findOtherByWorkflowPath(workspaceId, agentId, repoRow.fullName, wfPath);
    if (clash) {
      throw new ValidationError('Another agent already exports to the same file name; rename this agent', {
        field: 'name',
      });
    }

    const m = await this.manifestFor(agent);
    const defaultWorkflow = renderWorkflow({
      slug,
      agentName: agent.name,
      triggers: input.triggers,
      postAs: input.post_as,
    });
    const runnerJs = await this.readBundle();
    return {
      agent,
      repoFullName: repoRow.fullName,
      repoRef: { owner: repoRow.owner, name: repoRow.name },
      slug,
      manifestPath: agentManifestPath(slug),
      manifestYaml: m.yaml,
      manifestHash: m.hash,
      skills: m.skills,
      workflowPath: wfPath,
      defaultWorkflow,
      runnerJs,
    };
  }

  private files(p: Prepared, workflowText: string): CiFile[] {
    return buildFiles({
      manifestPath: p.manifestPath,
      manifestYaml: p.manifestYaml,
      skills: p.skills,
      memory: '',
      workflowPath: p.workflowPath,
      workflowText,
      runnerJs: p.runnerJs,
    });
  }

  private forResponse(files: CiFile[], runnerJs: string): CiFile[] {
    const note = runnerPlaceholder(Buffer.byteLength(runnerJs, 'utf8'));
    return files.map((f) => (f.path === RUNNER_PATH ? { ...f, contents: note } : f));
  }

  /** GitHub failure -> ExternalServiceError without token or raw response body. */
  private async gh<T>(step: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof AppError) throw err;
      const status = (err as { status?: unknown })?.status;
      const code = typeof status === 'number' ? ` (HTTP ${status})` : '';
      throw new ExternalServiceError(`GitHub failed while ${step}${code}. Check the token and repository access.`);
    }
  }
}
