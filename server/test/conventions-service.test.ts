import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import type { Container } from '../src/platform/container.js';
import { ExternalServiceError, ValidationError } from '../src/platform/errors.js';
import { ConventionsService, listConfigFiles } from '../src/modules/conventions/service.js';
import type {
  ConventionRepoRow,
  ConventionRow,
  ConventionsRepository,
  InsertConvention,
  UpsertScan,
} from '../src/modules/conventions/repository.js';

/**
 * Spec §7 — sampling is code only (0 model calls); one scan = exactly ONE
 * completeStructured call. DB + repo-intel are in-memory fakes.
 */

let clone: string;

beforeAll(async () => {
  clone = await mkdtemp(join(tmpdir(), 'conv-svc-'));
  await mkdir(join(clone, 'server', 'src'), { recursive: true });
  await mkdir(join(clone, 'node_modules', 'x'), { recursive: true });
  await writeFile(join(clone, 'tsconfig.json'), '{ "compilerOptions": { "strict": true } }');
  await writeFile(join(clone, 'server', 'eslint.config.js'), 'export default [];');
  await writeFile(join(clone, 'node_modules', 'tsconfig.json'), '{}');
  await writeFile(join(clone, 'server', 'src', 'a.ts'), "export const a = () => {\n  return 'a';\n};\n");
});
afterAll(async () => {
  await rm(clone, { recursive: true, force: true });
});

function setup(opts: { clonePath?: string | null; samples?: string[]; llm?: MockLLMProvider } = {}) {
  const inserted: InsertConvention[] = [];
  const scans: UpsertScan[] = [];
  const repoRow: ConventionRepoRow = {
    id: 'r1',
    workspaceId: 'ws',
    owner: 'acme',
    name: 'app',
    fullName: 'acme/app',
    clonePath: opts.clonePath === undefined ? clone : opts.clonePath,
  };
  const repo = {
    getRepo: async () => repoRow,
    listByRepo: async (): Promise<ConventionRow[]> =>
      inserted.map((c, i) => ({
        id: `c${i}`,
        ...c,
        accepted: false,
        status: 'pending' as const,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
    listByStatus: async () => [],
    lockRepoForScan: async () => {},
    deletePending: async () => {},
    insertMany: async (rows: InsertConvention[]) => void inserted.push(...rows),
    getScan: async () => undefined,
    upsertScan: async (s: UpsertScan) => void scans.push(s),
  } as unknown as ConventionsRepository;

  const llm =
    opts.llm ??
    new MockLLMProvider('openai', {
      structuredBySchema: {
        ConventionExtraction: {
          candidates: [
            {
              category: 'style',
              rule: 'Export arrow functions as consts',
              evidence_path: 'server/src/a.ts',
              evidence_snippet: 'export const a = () => {',
              confidence: 0.9,
            },
            {
              category: 'style',
              rule: 'Invented rule',
              evidence_path: 'server/src/a.ts',
              evidence_snippet: 'function nope() {}',
              confidence: 0.5,
            },
          ],
        },
      },
    });
  const fakeDb = {
    select: () => ({ from: () => ({ where: async () => [] }) }), // feature-model settings: none
    transaction: async (cb: (tx: unknown) => unknown) => cb({}),
  };
  const container = {
    db: fakeDb,
    llm: async () => llm,
    repoIntel: { getConventionSamples: async () => opts.samples ?? ['server/src/a.ts'] },
  } as unknown as Container;
  return { service: new ConventionsService(container, repo), llm, inserted, scans };
}

describe('ConventionsService', () => {
  it('lists configs at the root and first-level dirs only (node_modules skipped)', async () => {
    expect(await listConfigFiles(clone)).toEqual(['tsconfig.json', 'server/eslint.config.js']);
  });

  it('sampling = configs + ranked files, with NO model call', async () => {
    const { service, llm } = setup();
    const { files } = await service.sampleFiles('ws', 'r1');
    expect(files.map((f) => f.path)).toEqual(['tsconfig.json', 'server/eslint.config.js', 'server/src/a.ts']);
    expect(llm.calls).toHaveLength(0);
  });

  it('extract makes exactly ONE completeStructured call and stores only verified candidates', async () => {
    const { service, llm, inserted, scans } = setup();
    const list = await service.extract('ws', 'r1');
    expect(llm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    expect(llm.calls).toHaveLength(1);
    expect((llm.calls[0]!.req as { schemaName: string }).schemaName).toBe('ConventionExtraction');
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({ evidenceLineStart: 1, evidenceLineEnd: 1, category: 'style' });
    expect(scans[0]).toMatchObject({ sampleCount: 3, keptCount: 1, droppedCount: 1, model: 'openai/gpt-5.4' });
    expect(list.items).toHaveLength(1);
  });

  it('no clone / not indexed → ValidationError before any model call', async () => {
    const a = setup({ clonePath: null });
    await expect(a.service.extract('ws', 'r1')).rejects.toThrow(new ValidationError('Repository is not cloned yet'));
    const b = setup({ samples: [] });
    await expect(b.service.extract('ws', 'r1')).rejects.toThrow('Repository is not indexed yet');
    expect(a.llm.calls.length + b.llm.calls.length).toBe(0);
  });

  it('model failure → ExternalServiceError with a readable message', async () => {
    const broken = new MockLLMProvider('openai', { structuredBySchema: { ConventionExtraction: { nope: 1 } } });
    const { service } = setup({ llm: broken });
    const err = await service.extract('ws', 'r1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ExternalServiceError);
    expect((err as Error).message).toMatch(/^Convention extraction failed \(openai\/gpt-5\.4\)/);
  });
});
