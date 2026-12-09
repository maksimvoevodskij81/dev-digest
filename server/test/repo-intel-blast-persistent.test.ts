import { describe, it, expect } from 'vitest';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import { MAX_CALLERS_PER_SYMBOL } from '../src/modules/repo-intel/constants.js';

/**
 * Persistent blast path (tryPersistentBlast) with a fake repository.
 * No Postgres: the service's `repo` is replaced, like repo-intel-facade-degraded.test.ts.
 */

interface CallerRow {
  fromPath: string;
  toSymbol: string;
  line: number;
  rank: number;
}

function build(opts: {
  decls: { path: string; name: string; kind: string }[];
  callers: CallerRow[];
}): RepoIntelService {
  const container = { config: { repoIntelEnabled: true }, db: {} as never } as never;
  const svc = new RepoIntelService(container);
  (svc as unknown as { repo: Record<string, unknown> }).repo = {
    tryGetIndexState: async () => ({ status: 'full' }),
    getSymbolRows: async (_r: string, paths: string[]) =>
      opts.decls.filter((d) => paths.includes(d.path)).map((d) => ({ ...d, line: 1 })),
    getResolvedCallers: async () => opts.callers,
    getFileFacts: async () => [],
  };
  return svc;
}

describe('RepoIntel persistent blast', () => {
  it('persistent blast drops callers in the declaring file', async () => {
    const svc = build({
      decls: [{ path: 'src/a.ts', name: 'foo', kind: 'function' }],
      callers: [
        { fromPath: 'src/a.ts', toSymbol: 'foo', line: 5, rank: 99 },
        { fromPath: 'src/b.ts', toSymbol: 'foo', line: 7, rank: 10 },
      ],
    });
    const blast = await svc.getBlastRadius('r1', ['src/a.ts']);
    expect(blast.degraded).toBe(false);
    expect(blast.callers.map((c) => c.file)).toEqual(['src/b.ts']);
  });

  it('persistent blast caps callers per symbol, not globally', async () => {
    const callers: CallerRow[] = [];
    for (let i = 0; i < 25; i += 1) {
      callers.push({ fromPath: `src/x${i}.ts`, toSymbol: 'big', line: i + 1, rank: 100 - i });
    }
    for (let i = 0; i < 3; i += 1) {
      callers.push({ fromPath: `src/y${i}.ts`, toSymbol: 'small', line: i + 1, rank: 50 - i });
    }
    const svc = build({
      decls: [
        { path: 'src/a.ts', name: 'big', kind: 'function' },
        { path: 'src/a.ts', name: 'small', kind: 'function' },
      ],
      callers,
    });
    const blast = await svc.getBlastRadius('r1', ['src/a.ts']);
    const count = (s: string) => blast.callers.filter((c) => c.viaSymbol === s).length;
    expect(MAX_CALLERS_PER_SYMBOL).toBe(20);
    expect(count('big')).toBe(20);
    expect(count('small')).toBe(3);
    // highest-rank callers are kept
    expect(blast.callers.filter((c) => c.viaSymbol === 'big').map((c) => c.rank)).not.toContain(80);
  });
});
