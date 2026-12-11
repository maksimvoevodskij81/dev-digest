import { describe, it, expect } from 'vitest';
import {
  ProjectDoc,
  ProjectDocList,
  ProjectDocContent,
  Attachment,
  AttachmentsView,
  DocAttachedTo,
  ResolvedProjectDoc,
  SetAttachmentsBody,
  DocAttachmentToggleBody,
  DocPathQuery,
  RepoIdQuery,
  DEFAULT_PROJECT_CONTEXT_ROOTS,
  PROJECT_CONTEXT_BUDGET_TOKENS,
  PROJECT_DOC_MAX_BYTES,
  PROJECT_DOC_LIST_CAP,
} from '@devdigest/shared/contracts/project-context.js';
import { RunTrace } from '@devdigest/shared/contracts/trace.js';

const UUID = '3f2b8c1e-5a4d-4e6f-9b1a-2c3d4e5f6a7b';

const doc = {
  path: 'specs/a/spec.md',
  type: 'spec',
  size_bytes: 120,
  tokens: 30,
  tokens_estimated: false,
  updated_at: '2026-12-08T10:00:00.000Z',
  used_by_agents: 2,
};
const resolved = {
  path: 'docs/x.md',
  type: 'doc',
  origin: { kind: 'agent', id: UUID, name: 'Security' },
  status: 'attached',
  reason: null,
  tokens: 10,
  text: 'hello',
};
const oldTrace = {
  config: { agent: 'a', model: 'm' },
  stats: { duration_ms: 1, tokens_in: 1, tokens_out: 1, findings: 0, grounding: 'ok' },
  prompt_assembly: { system: 's', user: 'u' },
  tool_calls: [],
  raw_output: '',
  memory_pulled: [],
  specs_read: [],
  log: [],
};

describe('project-context contract', () => {
  it('parses a valid sample of every shape', () => {
    expect(ProjectDoc.safeParse(doc).success).toBe(true);
    expect(ProjectDocList.safeParse({ status: 'ok', roots: ['**/docs/**/*.md'], truncated: false, docs: [doc] }).success).toBe(true);
    expect(ProjectDocList.safeParse({ status: 'not_cloned', roots: [], truncated: false, docs: [] }).success).toBe(true);
    expect(ProjectDocContent.safeParse({ path: 'a.md', type: 'other', tokens: 1, text: 't', truncated: false }).success).toBe(true);
    expect(Attachment.safeParse({ owner_kind: 'skill', owner_id: UUID, path: 'a.md' }).success).toBe(true);
    expect(AttachmentsView.safeParse({ repo_id: UUID, paths: ['a.md'], not_in_repo: [] }).success).toBe(true);
    expect(DocAttachedTo.safeParse({ path: 'a.md', agents: [{ id: UUID, name: 'A' }], skills: [] }).success).toBe(true);
    expect(ResolvedProjectDoc.safeParse(resolved).success).toBe(true);
    expect(
      ResolvedProjectDoc.safeParse({ ...resolved, status: 'skipped', reason: 'over_budget', tokens: 0, text: null }).success,
    ).toBe(true);
    expect(DocAttachmentToggleBody.safeParse({ path: 'a.md', owner_kind: 'agent', owner_id: UUID, attached: true }).success).toBe(true);
    expect(DocPathQuery.safeParse({ path: 'a.md' }).success).toBe(true);
    expect(RepoIdQuery.safeParse({ repoId: UUID }).success).toBe(true);
  });

  it('rejects a ResolvedProjectDoc with an unknown reason', () => {
    expect(ResolvedProjectDoc.safeParse({ ...resolved, status: 'skipped', reason: 'bogus' }).success).toBe(false);
  });

  it('parses an OLD RunTrace without project_context, and a new one with it', () => {
    const old = RunTrace.safeParse(oldTrace);
    expect(old.success).toBe(true);
    if (old.success) expect(old.data.project_context).toBeUndefined();
    const next = RunTrace.safeParse({ ...oldTrace, project_context: [resolved] });
    expect(next.success).toBe(true);
    if (next.success) expect(next.data.project_context).toHaveLength(1);
  });

  it('SetAttachmentsBody defaults detach to [] and caps paths at 1000', () => {
    const ok = SetAttachmentsBody.parse({ repo_id: UUID, paths: ['a.md'] });
    expect(ok.detach).toEqual([]);
    const paths = Array.from({ length: PROJECT_DOC_LIST_CAP + 1 }, (_, i) => `d/${i}.md`);
    expect(SetAttachmentsBody.safeParse({ repo_id: UUID, paths }).success).toBe(false);
    expect(SetAttachmentsBody.safeParse({ repo_id: UUID, paths: [1] }).success).toBe(false);
  });

  it('exports the shared limits', () => {
    expect(PROJECT_CONTEXT_BUDGET_TOKENS).toBe(16000);
    expect(PROJECT_DOC_MAX_BYTES).toBe(512 * 1024);
    expect(PROJECT_DOC_LIST_CAP).toBe(1000);
    expect(DEFAULT_PROJECT_CONTEXT_ROOTS).toEqual(['**/{specs,docs,insights}/**/*.md']);
  });
});
