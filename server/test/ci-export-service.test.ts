import { describe, it, expect, vi } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { CiExportRequest } from '@devdigest/shared/contracts/ci-export.js';
import { CiExportService } from '../src/modules/ci/export-service.js';
import { MockGitHubClient, MockGitHubActionsClient } from '../src/adapters/mocks.js';
import { ConfigError, ExternalServiceError, NotFoundError, ValidationError } from '../src/platform/errors.js';

const BUNDLE = 'RUNNER_BYTES_'.repeat(1000);
const agent = {
  id: 'a1', name: 'Rev Agent', provider: 'openrouter', model: 'gpt-4o-mini', systemPrompt: 'Review.',
  strategy: 'single-pass', ciFailOn: 'never',
};

function build(o: { agent?: Partial<typeof agent>; github?: MockGitHubClient; clash?: boolean; existing?: unknown; skills?: { enabled: boolean; name: string; body: string }[] } = {}) {
  const github = o.github ?? new MockGitHubClient();
  const actions = new MockGitHubActionsClient();
  const container = {
    db: {},
    agentsRepo: {
      getById: async (_w: string, id: string) => (id === 'a1' ? { ...agent, ...o.agent } : undefined),
      linkedSkills: async () => (o.skills ?? []).map((skill) => ({ skill, order: 0 })),
    },
    github: async () => github,
    githubActions: async () => actions,
    workProfile: {
      tokenClassFor: async () => 'personal' as const,
      classify: async () => ({ profile: 'personal', reason: null }),
      resolveRoute: async (configured: { provider: never; model: string }) => ({ profile: 'personal' as const, provider: configured.provider, model: configured.model, remappedFrom: null, reason: null }),
    } as never,
  };
  const svc = new CiExportService(container as never, async () => BUNDLE);
  const upserts: Record<string, unknown>[] = [];
  (svc as unknown as { repo: unknown }).repo = {
    getWorkspaceRepo: async (_w: string, full: string) =>
      full === 'acme/repo' ? { owner: 'acme', name: 'repo', fullName: full } : undefined,
    findOtherByWorkflowPath: async () => (o.clash ? { id: 'x' } : undefined),
    getByKey: async () => o.existing,
    upsertInstallation: async (v: Record<string, unknown>) => {
      upserts.push(v);
      return { id: 'i', installedAt: new Date(), updatedAt: new Date(), ...v };
    },
  };
  return { svc, github, actions, upserts };
}
const req = (o: Record<string, unknown> = {}) => CiExportRequest.parse({ repo: 'acme/repo', ...o });

describe('CiExportService.preview', () => {
  it('makes no GitHub call and replaces the runner with a placeholder', async () => {
    // expected: NF-1; real size in runner_bytes
    const { svc, github, actions } = build();
    const res = await svc.preview('w', 'a1', req());
    expect(github.committed).toHaveLength(0);
    expect(actions.calls).toHaveLength(0);
    expect(res.runner_bytes).toBe(BUNDLE.length);
    const runner = res.files.find((f) => f.path === '.devdigest/runner/index.js')!;
    expect(runner.contents).not.toContain('RUNNER_BYTES');
  });
  it('rejects target circle with 422, unknown agent/repo with 404', async () => {
    // expected: AC-5
    const { svc } = build();
    await expect(svc.preview('w', 'a1', req({ target: 'circle' }))).rejects.toBeInstanceOf(ValidationError);
    await expect(svc.preview('w', 'nope', req())).rejects.toBeInstanceOf(NotFoundError);
    await expect(svc.preview('w', 'a1', req({ repo: 'x/y' }))).rejects.toBeInstanceOf(NotFoundError);
  });
  it.each(['openai', 'anthropic'])('refuses provider %s on preview and export, writes nothing', async (provider) => {
    // expected: the CI runner calls only OpenRouter, so this agent could never run there
    const { svc, github, upserts } = build({ agent: { provider } });
    const refusal = { statusCode: 422, message: expect.stringContaining('OpenRouter'), details: { field: 'provider' } };
    await expect(svc.preview('w', 'a1', req())).rejects.toMatchObject(refusal);
    await expect(svc.export('w', 'a1', req({ action: 'open_pr' }))).rejects.toMatchObject(refusal);
    await expect(svc.export('w', 'a1', req({ action: 'files' }))).rejects.toMatchObject(refusal);
    expect(github.committed).toHaveLength(0);
    expect(upserts).toHaveLength(0);
  });
  it('rejects a workflow file clash naming "name"', async () => {
    // expected: EC-15
    const { svc } = build({ clash: true });
    await expect(svc.preview('w', 'a1', req())).rejects.toMatchObject({ details: { field: 'name' } });
  });
  it('exports only enabled skills', async () => {
    const { svc } = build({ skills: [{ enabled: true, name: 'A', body: 'x' }, { enabled: false, name: 'B', body: 'y' }] });
    const res = await svc.preview('w', 'a1', req());
    expect(res.files.map((f) => f.path)).toContain('.devdigest/skills/a.md');
    expect(res.files.map((f) => f.path)).not.toContain('.devdigest/skills/b.md');
  });
});

describe('CiExportService.export open_pr', () => {
  it('commits to devdigest/ci with the real runner and edited workflow, then opens a PR', async () => {
    // expected: AC-7, AC-13; response has no runner bytes
    const { svc, github, upserts } = build();
    const res = await svc.export('w', 'a1', req({ workflow_text: 'name: edited\n' }));
    expect(github.committed).toHaveLength(1);
    const c = github.committed[0]!;
    expect(c.branch).toBe('devdigest/ci');
    expect(c.base).toBe('main');
    expect(c.files.find((f) => f.path === '.devdigest/runner/index.js')!.contents).toBe(BUNDLE);
    expect(c.files.find((f) => f.path.startsWith('.github/workflows/'))!.contents).toBe('name: edited\n');
    expect(github.openedPrs).toHaveLength(1);
    expect(res.pr_url).toBe('https://github.com/mock/mock/pull/1');
    expect(JSON.stringify(res)).not.toContain('RUNNER_BYTES');
    expect(upserts[0]).toMatchObject({ workflowVersion: 1, repositoryId: 1, triggers: ['opened', 'synchronize'] });
  });
  it('rejects base devdigest/ci before any GitHub call', async () => {
    // expected: AC-13
    const { svc, github } = build();
    await expect(svc.export('w', 'a1', req({ base: 'devdigest/ci' }))).rejects.toBeInstanceOf(ValidationError);
    expect(github.committed).toHaveLength(0);
  });
  it('reuses an open PR', async () => {
    // expected: AC-14
    const github = new MockGitHubClient();
    github.openedPrs.push({ title: 't', head: 'devdigest/ci', base: 'main', body: '' });
    const { svc } = build({ github });
    await svc.export('w', 'a1', req());
    expect(github.openedPrs).toHaveLength(1);
  });
  it('maps a commit failure to ExternalServiceError without saving or leaking the message', async () => {
    // expected: AC-18
    const github = new MockGitHubClient();
    github.commitFiles = vi.fn().mockRejectedValue(Object.assign(new Error('token ghp_SECRET bad'), { status: 403 }));
    const { svc, upserts } = build({ github });
    const err = await svc.export('w', 'a1', req()).catch((e) => e);
    expect(err).toBeInstanceOf(ExternalServiceError);
    expect(err.message).not.toContain('ghp_SECRET');
    expect(err.message).toContain('403');
    expect(upserts).toHaveLength(0);
  });
  it('keeps the ConfigError of a missing token', async () => {
    const { svc } = build();
    (svc as unknown as { container: { github: () => Promise<never> } }).container.github = async () => {
      throw new ConfigError('GITHUB_TOKEN is not configured');
    };
    await expect(svc.export('w', 'a1', req())).rejects.toThrow('GITHUB_TOKEN is not configured');
  });
});

describe('CiExportService.export files', () => {
  it('returns a zip with the real runner, no GitHub call, and keeps the stored pr_url', async () => {
    // expected: AC-15, AC-16
    const { svc, github, actions, upserts } = build({
      existing: { workflowVersion: 1, workflowHash: 'old', prUrl: 'https://pr', repositoryId: 7 },
    });
    const res = await svc.export('w', 'a1', req({ action: 'files' }));
    expect(github.committed).toHaveLength(0);
    expect(actions.calls).toHaveLength(0);
    const zip = unzipSync(new Uint8Array(Buffer.from(res.zip_base64!, 'base64')));
    expect(strFromU8(zip['.devdigest/runner/index.js']!)).toBe(BUNDLE);
    expect(upserts[0]).toMatchObject({ prUrl: 'https://pr', repositoryId: 7, workflowVersion: 2 });
  });
});
