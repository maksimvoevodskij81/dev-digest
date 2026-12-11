import { describe, it, expect } from 'vitest';
import { PrBrief } from '@devdigest/shared';
import {
  BriefModelOutput,
  BriefMeta,
  PrBriefResponse,
} from '@devdigest/shared/contracts/brief-api.js';
import { normalizeBriefPath } from '../src/modules/brief/paths.js';

const brief = {
  intent: { intent: '', in_scope: [], out_of_scope: [] },
  blast: { changed_symbols: [], downstream: [], summary: '' },
  risks: { risks: [] },
  history: { history: [] },
  summary: 'ok',
  review_focus: [{ file: 'a.ts', line: 1, reason: 'r' }],
};

const meta = {
  head_sha: 'abc',
  generated_at: '2026-12-08T10:00:00.000Z',
  provider: 'openai',
  model: 'm',
  attempts: 1,
  input_tokens: 100,
  budget_tokens: 8000,
  missing: [],
  blast_reason: null,
  blast_partial: false,
  specs_used: [
    {
      path: 'docs/a.md',
      type: 'spec',
      origin: { kind: 'agent', id: '1', name: 'A' },
      status: 'attached',
      reason: null,
      tokens: 10,
    },
  ],
  truncated: [],
  dropped: { risk_file_refs: 0, risks: 0, review_focus: 0 },
};

describe('brief contracts', () => {
  it('parses PrBrief with summary + review_focus and rejects one without summary', () => {
    expect(PrBrief.safeParse(brief).success).toBe(true);
    const { summary: _s, ...noSummary } = brief;
    expect(PrBrief.safeParse(noSummary).success).toBe(false);
  });

  it('rejects BriefModelOutput with line 0', () => {
    const ok = { summary: 's', risks: [], review_focus: [{ file: 'a.ts', line: 1, reason: 'r' }] };
    expect(BriefModelOutput.safeParse(ok).success).toBe(true);
    const bad = { ...ok, review_focus: [{ file: 'a.ts', line: 0, reason: 'r' }] };
    expect(BriefModelOutput.safeParse(bad).success).toBe(false);
  });

  it('parses PrBriefResponse with null brief and meta', () => {
    const r = PrBriefResponse.safeParse({ pr_id: 'x', brief: null, meta: null, current_head_sha: 'abc', stale: false });
    expect(r.success).toBe(true);
  });

  it('parses valid meta and rejects an unknown specs_used.reason', () => {
    expect(BriefMeta.safeParse(meta).success).toBe(true);
    const bad = { ...meta, specs_used: [{ ...meta.specs_used[0], status: 'skipped', reason: 'nope' }] };
    expect(BriefMeta.safeParse(bad).success).toBe(false);
  });
});

describe('normalizeBriefPath', () => {
  it('removes exactly one leading ./ or /', () => {
    expect(normalizeBriefPath('./a.ts')).toBe('a.ts');
    expect(normalizeBriefPath('/a.ts')).toBe('a.ts');
    expect(normalizeBriefPath('.//a.ts')).toBe('/a.ts');
    expect(normalizeBriefPath('a\\b.ts')).toBe('a\\b.ts');
    expect(normalizeBriefPath(' a.ts')).toBe(' a.ts');
  });
});
