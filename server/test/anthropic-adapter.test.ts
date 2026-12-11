import { describe, it, expect, vi } from 'vitest';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import type { ChatMessage } from '@devdigest/shared';
import { AnthropicProvider, toDefsSchema } from '../src/adapters/llm/anthropic.js';
import { estimateCost } from '../src/adapters/llm/pricing.js';
import { loadConfig } from '../src/platform/config.js';
import { ExternalServiceError } from '../src/platform/errors.js';

const messages: ChatMessage[] = [
  { role: 'system', content: 'sys' },
  { role: 'user', content: 'hi' },
];
// Shared sub-schema used twice -> zod emits `definitions` + `$ref`; min/max are
// constraints that structured outputs reject and the SDK helper must strip.
const Tag = z.object({ name: z.string().min(1) });
const Schema = z.object({ score: z.number().min(0).max(100), a: Tag, b: Tag });
const base = { model: 'claude-opus-5-5', schema: Schema, schemaName: 'Answer', messages };
const valid = { score: 7, a: { name: 'x' }, b: { name: 'y' } };

const res = (text: string, stop_reason = 'end_turn') => ({
  content: [
    { type: 'thinking', thinking: '', signature: 's' },
    { type: 'text', text },
  ],
  stop_reason,
  usage: { input_tokens: 10, output_tokens: 5 },
});

function provider(create: ReturnType<typeof vi.fn>) {
  const p = new AnthropicProvider('k');
  (p as unknown as { client: unknown }).client = { messages: { create } };
  return p;
}

describe('AnthropicProvider request shape (current Claude models)', () => {
  it('structured call uses output_config JSON schema, no temperature, no tools/tool_choice', async () => {
    const create = vi.fn().mockResolvedValue(res(JSON.stringify(valid)));
    const out = await provider(create).completeStructured({ ...base, temperature: 0 });
    const body = create.mock.calls[0]![0];
    // Expected: forced tool use and sampling params are gone (both 400 on Opus 5.5).
    expect(body).not.toHaveProperty('temperature');
    expect(body).not.toHaveProperty('tools');
    expect(body).not.toHaveProperty('tool_choice');
    expect(body.system).toBe('sys');
    expect(body.output_config.format.type).toBe('json_schema');
    // Expected: refs point at $defs, and min/max were stripped from the API schema.
    const schemaText = JSON.stringify(body.output_config.format.schema);
    expect(schemaText).not.toContain('#/definitions/');
    expect(schemaText).not.toMatch(/"minimum"|"maximum"|"minLength"/);
    // Expected: the text block (not the thinking block) is the parsed answer.
    expect(out.data).toEqual(valid);
    expect(out.attempts).toBe(1);
  });

  it('a stripped constraint is still enforced by zod: out-of-range answer is repaired', async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce(res(JSON.stringify({ ...valid, score: 500 })))
      .mockResolvedValueOnce(res(JSON.stringify(valid)));
    const out = await provider(create).completeStructured({ ...base });
    // Expected: second attempt wins; the repair turn replays plain assistant text.
    expect(out.attempts).toBe(2);
    const second = create.mock.calls[1]![0];
    expect(second.messages[1]).toEqual({
      role: 'assistant',
      content: JSON.stringify({ ...valid, score: 500 }),
    });
  });

  it('refusal and max_tokens fail at once instead of reprompting', async () => {
    for (const stop of ['refusal', 'max_tokens']) {
      const create = vi.fn().mockResolvedValue(res('{"score":', stop));
      // Expected: a clear ExternalServiceError after a single call.
      await expect(provider(create).completeStructured({ ...base })).rejects.toBeInstanceOf(
        ExternalServiceError,
      );
      expect(create).toHaveBeenCalledTimes(1);
    }
  });

  it('plain completion sends no temperature and skips thinking blocks', async () => {
    const create = vi.fn().mockResolvedValue(res('OK'));
    const out = await provider(create).complete({ model: 'claude-sonnet-5-5', messages, temperature: 0.2 });
    // Expected: temperature is ignored for Anthropic; text comes from the text block only.
    expect(create.mock.calls[0]![0]).not.toHaveProperty('temperature');
    expect(out.text).toBe('OK');
    expect(out.costUsd).toBeCloseTo((10 * 2 + 5 * 10) / 1_000_000, 10);
  });
});

describe('toDefsSchema', () => {
  it('renames definitions to $defs and rewrites refs; leaves other schemas as is', () => {
    const s = { type: 'object', properties: { a: { $ref: '#/definitions/X' } }, definitions: { X: {} } };
    // Expected: same structure under $defs, refs repointed.
    expect(toDefsSchema(s)).toEqual({
      type: 'object',
      properties: { a: { $ref: '#/$defs/X' } },
      $defs: { X: {} },
    });
    const plain = { type: 'string' };
    // Expected: no definitions -> the same object back.
    expect(toDefsSchema(plain)).toBe(plain);
  });
});

describe('Claude pricing', () => {
  it('knows current Claude ids and the Haiku 5.5 long-prompt tier', () => {
    // Expected: list prices per 1M tokens.
    expect(estimateCost('claude-opus-5-5', 1_000_000, 1_000_000)).toBeCloseTo(24, 6);
    expect(estimateCost('claude-sonnet-5-5', 1_000_000, 0)).toBeCloseTo(2, 6);
    expect(estimateCost('claude-haiku-5-5', 100_000, 0)).toBeCloseTo(0.01, 6);
    // Expected: over 100K prompt tokens Haiku 5.5 bills $0.50 / $2.50.
    expect(estimateCost('claude-haiku-5-5', 200_000, 0)).toBeCloseTo(0.1, 6);
    expect(estimateCost('claude-opus-5-5-20260401', 1, 1)).toBeNull();
  });
});

describe('DEVDIGEST_HOME', () => {
  const env = (extra: Record<string, string>) =>
    ({ DATABASE_URL: 'postgres://x', NODE_ENV: 'test', ...extra }) as NodeJS.ProcessEnv;

  it('defaults to ~/.devdigest for secrets and clones', () => {
    const c = loadConfig(env({}));
    // Expected: unchanged behaviour when the variable is not set or empty.
    expect(c.secretsPath).toBe(join(homedir(), '.devdigest', 'secrets.json'));
    expect(c.cloneDir).toBe(join(homedir(), '.devdigest', 'workspace'));
    expect(loadConfig(env({ DEVDIGEST_HOME: '' })).secretsPath).toBe(c.secretsPath);
  });

  it('moves secrets and default clones; ~ is expanded; DEVDIGEST_CLONE_DIR still wins', () => {
    const c = loadConfig(env({ DEVDIGEST_HOME: '~/.devdigest-work' }));
    // Expected: both paths live under the new root.
    expect(c.secretsPath).toBe(join(homedir(), '.devdigest-work', 'secrets.json'));
    expect(c.cloneDir).toBe(join(homedir(), '.devdigest-work', 'workspace'));
    const c2 = loadConfig(env({ DEVDIGEST_HOME: '/tmp/dd', DEVDIGEST_CLONE_DIR: '/tmp/clones' }));
    // Expected: an explicit clone dir overrides the home default.
    expect(c2.secretsPath).toBe('/tmp/dd/secrets.json');
    expect(c2.cloneDir).toBe('/tmp/clones');
  });
});
