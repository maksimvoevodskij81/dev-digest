import { describe, it, expect, vi, afterEach } from 'vitest';
import { CiExportRequest } from '@devdigest/shared/contracts/ci-export.js';
import { CiExportService } from '../src/modules/ci/export-service.js';
import { CiIngestService } from '../src/modules/ci/ingest-service.js';
import { CiRunsRepository } from '../src/modules/ci/runs-repository.js';
import { ConfigError, WorkConfigError } from '../src/platform/errors.js';
import { MockGitHubClient, MockGitHubActionsClient } from '../src/adapters/mocks.js';
import { classifyRepo } from '../src/modules/work-profile/helpers.js';

const agent = { id: 'a1', name: 'Rev Agent', provider: 'openrouter', model: 'm', systemPrompt: 'x', strategy: 'single-pass', ciFailOn: 'never' };
const req = (o: Record<string, unknown> = {}) => CiExportRequest.parse({ repo: 'SkillsTown/app', ...o });

function build(owners: string[]) {
  const github = new MockGitHubClient();
  const actions = new MockGitHubActionsClient();
  const asked: string[] = [];
  const container = {
    db: {},
    agentsRepo: { getById: async () => agent, linkedSkills: async () => [] },
    workProfile: {
      tokenClassFor: async () => 'personal' as const,
      classify: async (_w: string, subjects: Parameters<typeof classifyRepo>[0][]) => classifyRepo(subjects[0]!, owners),
      resolveRoute: async (configured: { provider: never; model: string }) => ({ profile: 'personal' as const, provider: configured.provider, model: configured.model, remappedFrom: null, reason: null }),
    } as never,
    github: async (o?: string) => { asked.push(`gh:${o}`); return github; },
    githubActions: async (o?: string) => { asked.push(`gha:${o}`); return actions; },
  };
  const svc = new CiExportService(container as never, async () => 'BUNDLE');
  const upserts: unknown[] = [];
  (svc as unknown as { repo: unknown }).repo = {
    getWorkspaceRepo: async (_w: string, full: string) => ({ owner: full.split('/')[0], name: 'app', fullName: full, forkCheck: 'not_fork' }),
    findOtherByWorkflowPath: async () => undefined,
    getByKey: async () => undefined,
    upsertInstallation: async (v: unknown) => { upserts.push(v); return v; },
  };
  return { svc, github, actions, upserts, asked };
}

describe('CI export for work repos', () => {
  it.each(['preview', 'files', 'open_pr'])('refuses %s with 422 work_repo and writes nothing', async (mode) => {
    // expected: AC-20 - the runner only has OpenRouter, so a work repo is refused first
    const { svc, github, actions, upserts, asked } = build(['skillstown']);
    const p = mode === 'preview' ? svc.preview('w', 'a1', req()) : svc.export('w', 'a1', req({ action: mode }));
    await expect(p).rejects.toMatchObject({ statusCode: 422, details: { code: 'work_repo' }, message: expect.stringContaining('SkillsTown/app') });
    expect(github.committed).toHaveLength(0);
    expect(actions.calls).toHaveLength(0);
    expect(upserts).toHaveLength(0);
    expect(asked).toHaveLength(0);
  });

  it('asks GitHub with the repo owner for a personal repo', async () => {
    // expected: github(owner) and githubActions(owner) on open_pr
    const { svc, asked } = build([]);
    await svc.export('w', 'a1', req({ action: 'open_pr' })).catch(() => undefined);
    expect(asked).toContain('gh:SkillsTown');
  });
});

describe('CI ingest token by owner', () => {
  afterEach(() => vi.restoreAllMocks());
  it('asks githubActions(owner) per installation', async () => {
    // expected: EC-12
    vi.spyOn(CiRunsRepository.prototype, 'listGhaInstallations').mockResolvedValue([
      { id: 'i1', agentId: 'a1', repo: 'SkillsTown/app', repositoryId: null, workflowPath: '.github/workflows/x.yml', ciFailOn: 'critical', provider: 'openrouter', model: 'm' },
    ] as never);
    const asked: (string | undefined)[] = [];
    const actions = new MockGitHubActionsClient();
    const container = { db: {}, githubActions: async (o?: string) => { asked.push(o); return actions; } };
    const svc = new CiIngestService(container as never, { warn: vi.fn() });
    await svc.refresh('w').catch(() => undefined);
    expect(asked).toEqual(['SkillsTown']);
  });

  const inst = (repo: string) => ({ id: repo, agentId: 'a1', repo, repositoryId: null, workflowPath: '.github/workflows/x.yml', ciFailOn: 'critical', provider: 'openrouter', model: 'm' });

  it('skips a work installation without a work token and still refreshes personal ones', async () => {
    // expected: WorkConfigError for SkillsTown is a per-installation failure; the personal repo is still asked
    vi.spyOn(CiRunsRepository.prototype, 'listGhaInstallations').mockResolvedValue([inst('SkillsTown/app'), inst('me/app')] as never);
    const asked: (string | undefined)[] = [];
    const warn = vi.fn();
    const container = {
      db: {},
      githubActions: async (o?: string) => {
        asked.push(o);
        if (o === 'SkillsTown') throw new WorkConfigError('GITHUB_TOKEN_WORK');
        return new MockGitHubActionsClient();
      },
    };
    const svc = new CiIngestService(container as never, { warn });
    // expected: no throw (one installation did not fail), both owners were asked
    await expect(svc.refresh('w')).resolves.toBeDefined();
    expect(asked).toEqual(['SkillsTown', 'me']);
    // expected: logged without the secret name or value
    expect(warn).toHaveBeenCalledWith({ repo: 'SkillsTown/app', status: undefined }, 'CI refresh skipped an installation');
  });

  it('still rethrows a plain personal ConfigError', async () => {
    // expected: a missing personal token is a setup error and surfaces
    vi.spyOn(CiRunsRepository.prototype, 'listGhaInstallations').mockResolvedValue([inst('me/app')] as never);
    const container = { db: {}, githubActions: async () => { throw new ConfigError('GITHUB_TOKEN missing'); } };
    const svc = new CiIngestService(container as never, { warn: vi.fn() });
    await expect(svc.refresh('w')).rejects.toBeInstanceOf(ConfigError);
  });
  it('names the missing work token when every installation is a work one', async () => {
    vi.spyOn(CiRunsRepository.prototype, 'listGhaInstallations').mockResolvedValue([inst('SkillsTown/app')] as never);
    const container = { db: {}, githubActions: async () => { throw new WorkConfigError('GITHUB_TOKEN_WORK'); } };
    const svc = new CiIngestService(container as never, { warn: vi.fn() });
    // expected: the real cause (work token missing) surfaces, not "GitHub did not answer"
    await expect(svc.refresh('w')).rejects.toBeInstanceOf(WorkConfigError);
  });
});
