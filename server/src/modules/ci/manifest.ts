import { createHash } from 'node:crypto';
import { stringify } from 'yaml';
import { AgentManifest } from '@devdigest/shared';
import { ValidationError } from '../../platform/errors.js';

/** Structural subset of the agent row; keeps this file free of DB imports. */
export interface ManifestAgent {
  name: string;
  provider: 'openai' | 'anthropic' | 'openrouter';
  model: string;
  systemPrompt: string;
  strategy: 'single-pass' | 'map-reduce' | 'auto';
  ciFailOn: 'never' | 'critical' | 'warning' | 'any';
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Only [a-z0-9-], no leading/trailing dash. Empty result -> ValidationError naming `field`. */
export function slugify(name: string, field = 'name'): string {
  const slug = name
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '') // drop accents: é -> e
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!SLUG_RE.test(slug)) {
    throw new ValidationError(`"${field}" must contain at least one letter or digit`, { field });
  }
  return slug;
}

/** Slugs for skill file names; two names that collapse to one slug are rejected. */
export function skillSlugs(names: string[]): string[] {
  const slugs = names.map((n) => slugify(n, 'skills'));
  if (new Set(slugs).size !== slugs.length) {
    throw new ValidationError('Two skills have the same file name after normalizing', { field: 'skills' });
  }
  return slugs;
}

export function toAgentManifest(agent: ManifestAgent, skillNames: string[]): AgentManifest {
  const parsed = AgentManifest.safeParse({
    name: agent.name,
    provider: agent.provider,
    model: agent.model,
    system_prompt: agent.systemPrompt,
    skills: skillSlugs(skillNames),
    strategy: agent.strategy,
    ci_fail_on: agent.ciFailOn,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const field = String(issue.path[0] ?? 'manifest');
    throw new ValidationError(`Agent "${field}" is not valid for CI export: ${issue.message}`, { field });
  }
  return parsed.data;
}

export function manifestYaml(m: AgentManifest): string {
  return stringify(m);
}

/** First 12 hex chars of sha256 over the UTF-8 bytes. The runner uses the same algorithm. */
export function manifestHash(yamlText: string): string {
  return createHash('sha256').update(Buffer.from(yamlText, 'utf8')).digest('hex').slice(0, 12);
}
