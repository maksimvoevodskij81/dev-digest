import { describe, it, expect } from 'vitest';
import { EvalCaseService } from '../src/modules/eval/case-service.js';
import type { EvalRepository, EvalCaseRow, OwnerRef } from '../src/modules/eval/repository.js';
import { NotFoundError, ValidationError } from '../src/platform/errors.js';

const WS = 'ws-1';
const FID = '11111111-1111-4111-8111-111111111111';
const AGENT: OwnerRef = { kind: 'agent', id: 'agent-1' };
const SKILL: OwnerRef = { kind: 'skill', id: 'skill-1' };
const PATCH = '@@ -1,2 +1,3 @@\n a\n+b\n c';

class FakeRepo {
  cases: EvalCaseRow[] = [];
  async ownerName(_ws: string, o: OwnerRef) { return o.id === 'missing' ? undefined : 'owner'; }
  async lockOwner() { return 0; }
  async bumpDatasetVersion() { return 1; }
  async listCases() { return [...this.cases]; }
  async countByOwner() { return this.cases.length; }
  async getBySourceFinding() { return undefined; }
  async lastResultPerCase() { return []; }
  async insertCase(i: Record<string, unknown>) {
    const row = { ...i, id: 'c1', createdAt: new Date(), updatedAt: new Date() } as unknown as EvalCaseRow;
    this.cases.push(row);
    return row;
  }
}

function setup(over: { source?: string; decision?: 'accepted' | 'dismissed' | null; line?: number; agentId?: string | null } = {}) {
  const repo = new FakeRepo();
  const decision = over.decision === undefined ? 'accepted' : over.decision;
  const reviewRepo = {
    findingContext: async () => ({
      finding: {
        id: FID, file: 'src/a.ts', startLine: over.line ?? 2, endLine: over.line ?? 2, severity: 'medium', category: 'external', title: 'Unchecked input',
        acceptedAt: decision === 'accepted' ? new Date() : null, dismissedAt: decision === 'dismissed' ? new Date() : null,
      },
      review: { id: 'r1', workspaceId: WS, agentId: over.agentId === undefined ? null : over.agentId, source: over.source ?? 'copilot' },
      pull: { id: 'p1', workspaceId: WS, repoId: 'repo1', number: 7, title: 'PR', body: 'b', headSha: 'sha1' },
    }),
    getPrFiles: async () => [{ path: 'src/a.ts', patch: PATCH }],
    getRepo: async () => ({ fullName: 'o/n' }),
  };
  const db = { transaction: async (fn: (tx: unknown) => unknown) => fn({}) };
  const svc = new EvalCaseService({ db, reviewRepo } as never, repo as unknown as EvalRepository);
  return { svc, repo };
}

describe('eval case from an external finding', () => {
  it('accepted copilot finding -> must_find, no category, finding_source copilot', async () => {
    const { svc } = setup();
    const { draft } = await svc.draftFromFinding(WS, FID, AGENT);
    // expect: external accepted = must_find, severity kept, category null ('external' is not a FindingCategory)
    expect(draft!.expected.expectations[0]).toMatchObject({ kind: 'must_find', severity: 'medium', category: null });
    expect(draft!.source).toMatchObject({ finding_source: 'copilot', decision: 'accepted' });
    expect(draft!.owner_id).toBe('agent-1');
  });

  it('dismissed aikido finding -> must_not_flag and status draft', async () => {
    const { svc } = setup({ source: 'aikido', decision: 'dismissed' });
    const { draft } = await svc.draftFromFinding(WS, FID, SKILL);
    // expect: dismissed = must_not_flag, saved as draft
    expect(draft!.expected.expectations[0]).toMatchObject({ kind: 'must_not_flag' });
    expect(draft!.status).toBe('draft');
    expect(draft!.source.finding_source).toBe('aikido');
  });

  it('no owner -> 422 eval_owner_required', async () => {
    const { svc } = setup();
    // expect: validation error carrying the code
    await expect(svc.draftFromFinding(WS, FID)).rejects.toMatchObject({
      statusCode: 422, details: { code: 'eval_owner_required' },
    });
  });

  it('unknown owner -> 404', async () => {
    const { svc } = setup();
    await expect(svc.draftFromFinding(WS, FID, { kind: 'agent', id: 'missing' })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('line 0 -> 422 and nothing stored', async () => {
    const { svc, repo } = setup({ line: 0 });
    await expect(svc.draftFromFinding(WS, FID, AGENT)).rejects.toBeInstanceOf(ValidationError);
    await expect(
      svc.create(WS, SKILL, { finding_id: FID, name: 'x', diff: '', pr_meta: { title: 't', body: '' }, expected: { expectations: [], strict: false }, notes: null } as never),
    ).rejects.toBeInstanceOf(ValidationError);
    // expect: no case row was created
    expect(repo.cases).toHaveLength(0);
  });

  it('undecided external finding is refused', async () => {
    const { svc } = setup({ decision: null });
    await expect(svc.draftFromFinding(WS, FID, AGENT)).rejects.toBeInstanceOf(ValidationError);
  });

  it('save with a skill owner works', async () => {
    const { svc, repo } = setup();
    const { draft } = await svc.draftFromFinding(WS, FID, SKILL);
    const saved = await svc.create(WS, SKILL, {
      name: draft!.name, diff: draft!.input_diff, pr_meta: draft!.pr_meta, expected: draft!.expected, notes: null,
      finding_id: FID, preview_head_sha: 'sha1', preview_decision: 'accepted',
    } as never);
    // expect: stored with the skill as owner and the finding source
    expect(saved.owner_kind).toBe('skill');
    expect(repo.cases[0]).toMatchObject({ ownerKind: 'skill', ownerId: 'skill-1', sourceFindingId: FID });
  });

  it('agent finding keeps working: source is devdigest, category kept', async () => {
    const { svc } = setup({ source: 'devdigest', agentId: 'agent-1' });
    const { draft } = await svc.draftFromFinding(WS, FID);
    expect(draft!.source.finding_source).toBe('devdigest');
    expect(draft!.owner_id).toBe('agent-1');
  });
});
