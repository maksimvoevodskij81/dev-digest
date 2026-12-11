import { describe, it, expect, beforeEach } from 'vitest';
import { EvalCaseService } from '../src/modules/eval/case-service.js';
import type { EvalRepository, EvalCaseRow, OwnerRef } from '../src/modules/eval/repository.js';
import { ConflictError, NotFoundError, ValidationError } from '../src/platform/errors.js';

const WS = 'ws-1';
const FID = '11111111-1111-4111-8111-111111111111';
const AGENT = 'agent-1';
const OWNER: OwnerRef = { kind: 'agent', id: AGENT };
const PATCH = '@@ -1,2 +1,3 @@\n a\n+b\n c';
const meta = { title: 'T', body: 'B' };

// In-memory repository: only what the service calls. Records version bumps.
class FakeRepo {
  cases: EvalCaseRow[] = [];
  version = 0;
  seq = 0;
  ownerExists = true;
  async ownerName() { return this.ownerExists ? 'agent' : undefined; }
  async lockOwner() { return this.version; }
  async bumpDatasetVersion() { return ++this.version; }
  async listCases() { return [...this.cases]; }
  async getCase(_ws: string, id: string) { return this.cases.find((c) => c.id === id); }
  async countByOwner() { return this.cases.length; }
  async getBySourceFinding(_ws: string, _o: OwnerRef, fid: string) { return this.cases.find((c) => c.sourceFindingId === fid); }
  async lastResultPerCase() { return []; }
  async insertCase(i: Record<string, unknown>) {
    const row = { ...i, id: `c${++this.seq}`, createdAt: new Date(), updatedAt: new Date() } as unknown as EvalCaseRow;
    this.cases.push(row);
    return row;
  }
  async updateCase(_ws: string, id: string, patch: Partial<EvalCaseRow>) {
    const row = this.cases.find((c) => c.id === id);
    if (row) Object.assign(row, patch);
    return row;
  }
  async deleteCase(_ws: string, id: string) {
    const i = this.cases.findIndex((c) => c.id === id);
    return i < 0 ? undefined : this.cases.splice(i, 1)[0];
  }
  async confirmDraft(_tx: unknown, _ws: string, id: string) {
    const row = this.cases.find((c) => c.id === id && c.status === 'draft');
    if (row) row.status = 'active';
    return row;
  }
}

function setup() {
  const repo = new FakeRepo();
  const state = {
    files: [{ path: 'src/a.ts', patch: PATCH as string | null }],
    headSha: 'sha1',
    acceptedAt: new Date() as Date | null,
    dismissedAt: null as Date | null,
    reviewAgent: AGENT as string | null,
    reviewWs: WS,
  };
  const reviewRepo = {
    findingContext: async () => ({
      finding: {
        id: '11111111-1111-4111-8111-111111111111', file: 'src/a.ts', startLine: 2, endLine: 2, severity: 'high', category: 'bug', title: 'Null deref!',
        acceptedAt: state.acceptedAt, dismissedAt: state.dismissedAt,
      },
      review: { id: 'r1', workspaceId: state.reviewWs, agentId: state.reviewAgent },
      pull: { id: 'p1', workspaceId: WS, repoId: 'repo1', number: 7, title: 'PR', body: 'body', headSha: state.headSha },
    }),
    getPrFiles: async () => state.files,
    getRepo: async () => ({ fullName: 'o/n' }),
  };
  const db = { transaction: async (fn: (tx: unknown) => unknown) => fn({}) };
  const svc = new EvalCaseService({ db, reviewRepo } as never, repo as unknown as EvalRepository);
  return { svc, repo, state };
}

const exp = (kind: 'must_find' | 'must_not_flag' = 'must_find') => ({
  id: 'e1', kind, file: 'src/a.ts', start_line: 2, end_line: 2, severity: null, category: null, note: null,
});
const manual = (over: Record<string, unknown> = {}) => ({
  name: 'case-a', diff: `diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n${PATCH}`,
  pr_meta: meta, expected: { expectations: [exp()], strict: false }, notes: null, ...over,
});
const fromFinding = async (svc: EvalCaseService, over: Record<string, unknown> = {}) => {
  const { draft } = await svc.draftFromFinding(WS, FID);
  return {
    name: draft!.name, diff: draft!.input_diff, pr_meta: draft!.pr_meta, expected: draft!.expected, notes: null,
    finding_id: '11111111-1111-4111-8111-111111111111',
    preview_head_sha: draft!.source.head_sha ?? undefined, preview_decision: draft!.source.decision ?? undefined,
    ...over,
  } as never;
};

describe('EvalCaseService', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => { ctx = setup(); });

  it('pr_files changed after create -> case diff unchanged', async () => {
    const c = await ctx.svc.create(WS, OWNER, await fromFinding(ctx.svc));
    const before = c.input_diff;
    ctx.state.files = [{ path: 'src/a.ts', patch: '@@ -1 +1 @@\n-x\n+y' }];
    // expect: stored diff is the frozen copy
    expect((await ctx.svc.get(WS, c.id)).input_diff).toBe(before);
  });

  it('draft: accepted -> must_find with severity, source carries head sha, edited false', async () => {
    const { draft } = await ctx.svc.draftFromFinding(WS, FID);
    expect(draft!.expected.expectations[0]).toMatchObject({ kind: 'must_find', severity: 'high', category: 'bug' });
    expect(draft!.source).toMatchObject({ head_sha: 'sha1', decision: 'accepted', edited: false, repo: 'o/n' });
    expect(draft!.name).toBe('null-deref');
  });

  it('open finding -> 422', async () => {
    ctx.state.acceptedAt = null;
    await expect(ctx.svc.draftFromFinding(WS, FID)).rejects.toBeInstanceOf(ValidationError);
  });

  it('finding of another agent -> 404', async () => {
    const input = await fromFinding(ctx.svc);
    await expect(ctx.svc.create(WS, { kind: 'agent', id: 'other' }, input)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('finding of another workspace -> 404', async () => {
    ctx.state.reviewWs = 'ws-2';
    await expect(ctx.svc.draftFromFinding(WS, FID)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('head moved between preview and save -> 409', async () => {
    const input = await fromFinding(ctx.svc);
    ctx.state.headSha = 'sha2';
    await expect(ctx.svc.create(WS, OWNER, input)).rejects.toBeInstanceOf(ConflictError);
    expect(ctx.repo.cases).toHaveLength(0);
  });

  it('decision changed between preview and save -> 409', async () => {
    const input = await fromFinding(ctx.svc);
    ctx.state.acceptedAt = null;
    ctx.state.dismissedAt = new Date();
    await expect(ctx.svc.create(WS, OWNER, input)).rejects.toBeInstanceOf(ConflictError);
  });

  it('edited diff -> source.edited true, outside-range expectation -> 422', async () => {
    const input = (await fromFinding(ctx.svc)) as ReturnType<typeof manual>;
    const edited = { ...input, diff: input.diff.replace('+b', '+bb') };
    const c = await ctx.svc.create(WS, OWNER, edited as never);
    expect(c.source.edited).toBe(true);
    const bad = { ...manual({ name: 'other' }), expected: { expectations: [{ ...exp(), start_line: 90, end_line: 91 }], strict: false } };
    await expect(ctx.svc.create(WS, OWNER, bad as never)).rejects.toBeInstanceOf(ValidationError);
  });

  it('dismissed -> draft (no bump), confirm -> active (+1), second confirm no-op (no bump)', async () => {
    ctx.state.acceptedAt = null;
    ctx.state.dismissedAt = new Date();
    const input = await fromFinding(ctx.svc);
    const c = await ctx.svc.create(WS, OWNER, { ...input, expected: { expectations: [exp('must_not_flag')], strict: false } });
    expect(c.status).toBe('draft');
    expect(ctx.repo.version).toBe(0);
    expect((await ctx.svc.confirm(WS, c.id)).status).toBe('active');
    expect(ctx.repo.version).toBe(1);
    expect((await ctx.svc.confirm(WS, c.id)).status).toBe('active');
    expect(ctx.repo.version).toBe(1);
  });

  it('dismissed with confirm -> active, +1', async () => {
    ctx.state.acceptedAt = null;
    ctx.state.dismissedAt = new Date();
    const input = await fromFinding(ctx.svc);
    const c = await ctx.svc.create(WS, OWNER, { ...input, confirm: true, expected: { expectations: [exp('must_not_flag')], strict: false } });
    expect(c.status).toBe('active');
    expect(ctx.repo.version).toBe(1);
  });

  it('draft edit/delete -> no bump; active create/edit/delete -> +1', async () => {
    const a = await ctx.svc.create(WS, OWNER, manual() as never);
    expect(ctx.repo.version).toBe(1);
    await ctx.svc.update(WS, a.id, manual({ notes: 'x' }) as never);
    expect(ctx.repo.version).toBe(2);
    await ctx.svc.delete(WS, a.id);
    expect(ctx.repo.version).toBe(3);

    ctx.repo.cases.push({ id: 'd1', ownerKind: 'agent', ownerId: AGENT, name: 'dr', status: 'draft', inputDiff: manual().diff,
      expectedOutput: manual().expected, source: null, inputMeta: meta, createdAt: new Date(), updatedAt: new Date() } as unknown as EvalCaseRow);
    await ctx.svc.update(WS, 'd1', manual({ name: 'dr' }) as never);
    await ctx.svc.delete(WS, 'd1');
    // expect: drafts never bump
    expect(ctx.repo.version).toBe(3);
  });

  it('duplicate finding -> 422', async () => {
    const input = await fromFinding(ctx.svc);
    await ctx.svc.create(WS, OWNER, input);
    await expect(ctx.svc.create(WS, OWNER, { ...input, name: 'second' })).rejects.toBeInstanceOf(ValidationError);
    const again = await ctx.svc.draftFromFinding(WS, FID);
    expect(again.existing_case).not.toBeNull();
    expect(again.draft).toBeNull();
  });

  it('duplicate name -> 422', async () => {
    await ctx.svc.create(WS, OWNER, manual() as never);
    await expect(ctx.svc.create(WS, OWNER, manual() as never)).rejects.toBeInstanceOf(ValidationError);
  });

  it('201st case -> 422', async () => {
    for (let i = 0; i < 200; i++) ctx.repo.cases.push({ id: `x${i}`, name: `n${i}` } as EvalCaseRow);
    await expect(ctx.svc.create(WS, OWNER, manual() as never)).rejects.toThrow(/at most 200/);
  });

  it('no files -> warning, diff empty; too large -> reduced to the finding file', async () => {
    ctx.state.files = [];
    expect((await ctx.svc.draftFromFinding(WS, FID)).draft!.warnings.join()).toMatch(/No files/);
    ctx.state.files = [
      { path: 'src/a.ts', patch: PATCH },
      { path: 'big.ts', patch: '@@ -1 +1 @@\n+' + 'x'.repeat(200_001) },
    ];
    const d = (await ctx.svc.draftFromFinding(WS, FID)).draft!;
    expect(d.warnings).toContain('Diff reduced to src/a.ts (PR diff too large)');
    expect(d.input_diff).not.toContain('big.ts');
  });

  it('unknown owner -> 404', async () => {
    ctx.repo.ownerExists = false;
    await expect(ctx.svc.create(WS, OWNER, manual() as never)).rejects.toBeInstanceOf(NotFoundError);
  });
});
