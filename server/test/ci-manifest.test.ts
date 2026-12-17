import { describe, it, expect } from 'vitest';
import { parse } from 'yaml';
import { createHash } from 'node:crypto';
import { AgentManifest } from '@devdigest/shared';
import { ValidationError } from '../src/platform/errors.js';
import {
  slugify,
  skillSlugs,
  toAgentManifest,
  manifestYaml,
  manifestHash,
  type ManifestAgent,
} from '../src/modules/ci/manifest.js';

const agent: ManifestAgent = {
  name: 'Security Reviewer',
  provider: 'openrouter',
  model: 'anthropic/claude-sonnet-4',
  systemPrompt: 'Review the diff.\nBe brief.',
  strategy: 'single-pass',
  ciFailOn: 'critical',
};

describe('slugify', () => {
  it('returns only [a-z0-9-] without edge dashes', () => {
    // expected: odd characters collapse to single dashes, edges are trimmed
    expect(slugify('  --Hello, World!! ../../etc  ')).toBe('hello-world-etc');
    expect(slugify('A_B')).toBe('a-b');
    expect(slugify('Résumé')).toBe('resume');
  });

  it('matches the slug regex for hostile input', () => {
    for (const n of ['../../x', 'a/b\\c', 'Ünï cödé', 'x\ny', '${{ secrets.X }}']) {
      // expected: always a safe slug
      expect(slugify(n)).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
  });

  it('throws ValidationError naming the field when the slug is empty', () => {
    // expected: 422 with details.field = name
    expect(() => slugify('日本語 !!!')).toThrow(ValidationError);
    try {
      slugify('///');
    } catch (e) {
      expect((e as ValidationError).details).toEqual({ field: 'name' });
    }
  });
});

describe('skillSlugs', () => {
  it('rejects names that collapse to the same file or to nothing', () => {
    // expected: duplicates and empty slugs are errors naming `skills`
    expect(() => skillSlugs(['A b', 'a-b'])).toThrow(ValidationError);
    expect(() => skillSlugs(['???'])).toThrow(/skills/);
  });
});

describe('toAgentManifest / manifestYaml', () => {
  it('round-trips through AgentManifest', () => {
    // expected: parsed YAML equals the manifest object
    const m = toAgentManifest(agent, ['Style Guide']);
    const back = AgentManifest.parse(parse(manifestYaml(m)));
    expect(back).toEqual(m);
    expect(back.skills).toEqual(['style-guide']);
    expect(back.system_prompt).toBe(agent.systemPrompt);
  });

  it('writes skills: [] when there are none', () => {
    // expected: an empty list, not null or missing
    expect(parse(manifestYaml(toAgentManifest(agent, []))).skills).toEqual([]);
  });

  it('rejects an empty model naming the field', () => {
    // expected: ValidationError with details.field = model
    try {
      toAgentManifest({ ...agent, model: '' }, []);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ValidationError);
      expect((e as ValidationError).details).toEqual({ field: 'model' });
    }
  });

  it('contains no secrets or local paths', () => {
    // expected: nothing that looks like a key or an absolute path
    const y = manifestYaml(toAgentManifest(agent, ['x']));
    for (const bad of ['sk-', 'OPENROUTER', '/Users/', 'C:\\']) expect(y).not.toContain(bad);
  });
});

describe('manifestHash', () => {
  it('is the first 12 hex chars of sha256 over the utf8 bytes', () => {
    // expected: same algorithm as the runner, incl. non-ASCII text
    const y = 'name: "Привіт"\n';
    expect(manifestHash(y)).toBe(createHash('sha256').update(Buffer.from(y, 'utf8')).digest('hex').slice(0, 12));
    expect(manifestHash(y)).toMatch(/^[0-9a-f]{12}$/);
  });
});
