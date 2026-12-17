import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { CiExportRequest } from '@devdigest/shared/contracts/ci-export.js';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { Container } from '../src/platform/container.js';
import { loadConfig } from '../src/platform/config.js';
import { MockGitHubClient, MockGitHubActionsClient } from '../src/adapters/mocks.js';
import { CiExportService } from '../src/modules/ci/export-service.js';
import { NotFoundError } from '../src/platform/errors.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('CiExportService (Postgres)', () => {
  let pg: PgFixture;
  let svc: CiExportService;
  let ws: string;
  let agentId: string;
  const req = (o: Record<string, unknown> = {}) => CiExportRequest.parse({ repo: 'acme/repo', ...o });

  beforeAll(async () => {
    pg = await startPg();
    ws = (await seed(pg.handle.db)).workspaceId;
    const db = pg.handle.db;
    await db.insert(t.repos).values({ workspaceId: ws, owner: 'acme', name: 'repo', fullName: 'acme/repo' });
    const [a] = await db
      .insert(t.agents)
      .values({ workspaceId: ws, name: 'CI Agent', provider: 'openrouter', model: 'gpt-4o-mini', systemPrompt: 'Review.' })
      .returning();
    agentId = a!.id;
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    const container = new Container(config, db, { github: new MockGitHubClient(), githubActions: new MockGitHubActionsClient() });
    svc = new CiExportService(container, async () => 'bundle');
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('exports twice with the same workflow -> version 1; changed workflow -> version 2', async () => {
    // expected: AC-25, AC-16
    const a = await svc.export(ws, agentId, req({ action: 'files' }));
    const b = await svc.export(ws, agentId, req({ action: 'files' }));
    expect(a.installation.workflow_version).toBe(1);
    expect(b.installation.workflow_version).toBe(1);
    const c = await svc.export(ws, agentId, req({ action: 'files', workflow_text: 'name: changed\n' }));
    expect(c.installation.workflow_version).toBe(2);
    expect(await pg.handle.db.select().from(t.ciInstallations).where(eq(t.ciInstallations.agentId, agentId))).toHaveLength(1);
  });

  it('keeps repository_id and pr_url from a PR export when a zip export follows', async () => {
    // expected: AC-16
    await svc.export(ws, agentId, req({ workflow_text: 'name: pr\n' }));
    const z = await svc.export(ws, agentId, req({ action: 'files', workflow_text: 'name: pr\n' }));
    expect(z.installation.pr_url).toBe('https://github.com/mock/mock/pull/1');
    expect(z.installation.repository_id).toBe(1);
  });

  it('other workspace -> 404', async () => {
    // expected: AC-55
    const [w2] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' }).returning();
    await expect(svc.installations(w2!.id, agentId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('agent edit -> out_of_date true', async () => {
    // expected: AC-53
    expect((await svc.installations(ws, agentId))[0]!.out_of_date).toBe(false);
    await pg.handle.db.update(t.agents).set({ model: 'gpt-4o' }).where(eq(t.agents.id, agentId));
    expect((await svc.installations(ws, agentId))[0]!.out_of_date).toBe(true);
  });
});
