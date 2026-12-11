import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import type { StructuredAttempt } from '@devdigest/shared';
import { OpenRouterProvider } from '../src/llm/openrouter.js';

const Schema = z.object({ ok: z.boolean() });
const messages = [{ role: 'user' as const, content: 'hi' }];

const reply = (content: string, p = 10, c = 5) => ({
  choices: [{ message: { content } }],
  usage: { prompt_tokens: p, completion_tokens: c },
});

function setup(impl: (...args: unknown[]) => unknown) {
  const provider = new OpenRouterProvider('k');
  const create = vi.fn(impl);
  (provider as unknown as { client: unknown }).client = { chat: { completions: { create } } };
  return { provider, create };
}

const base = { model: 'm', schema: Schema, schemaName: 'S', messages };

describe('OpenRouterProvider completeStructured policy', () => {
  it('valid: 1 call with maxRetries 0 and a timeout, one valid event', async () => {
    const { provider, create } = setup(async () => reply('{"ok":true}'));
    const events: StructuredAttempt[] = [];
    const before = vi.fn();
    const r = await provider.completeStructured({
      ...base,
      policy: { transportRetries: 0, deadlineMs: 60_000, beforeRequest: before, onAttempt: (a) => events.push(a) },
    });
    expect(r.data).toEqual({ ok: true });
    expect(create).toHaveBeenCalledTimes(1);
    const opts = create.mock.calls[0]![1] as { maxRetries: number; timeout: number };
    expect(opts.maxRetries).toBe(0);
    expect(opts.timeout).toBeGreaterThan(0);
    expect(opts.timeout).toBeLessThanOrEqual(60_000);
    expect(before).toHaveBeenCalledTimes(1);
    expect(events).toEqual([{ attempt: 1, outcome: 'valid', tokensIn: 10, tokensOut: 5 }]);
  });

  it('invalid then valid: 2 calls, repair turn as plain assistant text, attempt events', async () => {
    const outputs = ['not json', '{"ok":true}'];
    const { provider, create } = setup(async () => reply(outputs.shift()!));
    const events: StructuredAttempt[] = [];
    const seen: number[] = [];
    const r = await provider.completeStructured({
      ...base,
      policy: {
        transportRetries: 0,
        beforeRequest: (m, a) => seen.push(m.length + a * 100),
        onAttempt: (a) => events.push(a),
      },
    });
    expect(r.attempts).toBe(2);
    expect(r.tokensIn).toBe(20);
    expect(create).toHaveBeenCalledTimes(2);
    expect(events.map((e) => `${e.attempt}/${e.outcome}`)).toEqual(['1/invalid', '2/valid']);
    expect(seen).toEqual([1 + 100, 3 + 200]);
    const second = (create.mock.calls[1]![0] as { messages: Array<{ role: string; content: string }> }).messages;
    expect(second[1]).toEqual({ role: 'assistant', content: 'not json' });
    expect(second[2]!.role).toBe('user');
  });

  it('request error: 1 call, error event, error rethrown', async () => {
    const { provider, create } = setup(async () => {
      throw new Error('boom');
    });
    const events: StructuredAttempt[] = [];
    await expect(
      provider.completeStructured({ ...base, policy: { transportRetries: 0, onAttempt: (a) => events.push(a) } }),
    ).rejects.toThrow('boom');
    expect(create).toHaveBeenCalledTimes(1);
    expect(events).toEqual([{ attempt: 1, outcome: 'error', tokensIn: 0, tokensOut: 0, error: 'boom' }]);
  });

  it('no choices: error event with the provider message', async () => {
    const { provider } = setup(async () => ({ error: { message: 'limit' } }));
    const events: StructuredAttempt[] = [];
    await expect(
      provider.completeStructured({ ...base, policy: { transportRetries: 0, onAttempt: (a) => events.push(a) } }),
    ).rejects.toThrow(/no choices.*limit/);
    expect(events).toHaveLength(1);
    expect(events[0]!.outcome).toBe('error');
  });

  it('throwing guard: 0 calls, no event', async () => {
    const { provider, create } = setup(async () => reply('{"ok":true}'));
    const onAttempt = vi.fn();
    await expect(
      provider.completeStructured({
        ...base,
        policy: {
          transportRetries: 0,
          beforeRequest: () => {
            throw new Error('too big');
          },
          onAttempt,
        },
      }),
    ).rejects.toThrow('too big');
    expect(create).not.toHaveBeenCalled();
    expect(onAttempt).not.toHaveBeenCalled();
  });

  it('exhausted deadline: 0 calls', async () => {
    const { provider, create } = setup(async () => reply('{"ok":true}'));
    await expect(
      provider.completeStructured({ ...base, policy: { transportRetries: 0, deadlineMs: 0 } }),
    ).rejects.toThrow(/deadline/);
    expect(create).not.toHaveBeenCalled();
  });

  it('three invalid outputs: 3 calls then fails', async () => {
    const { provider, create } = setup(async () => reply('nope'));
    const events: StructuredAttempt[] = [];
    await expect(
      provider.completeStructured({ ...base, policy: { transportRetries: 0, onAttempt: (a) => events.push(a) } }),
    ).rejects.toThrow(/schema validation/);
    expect(create).toHaveBeenCalledTimes(3);
    expect(events.map((e) => e.outcome)).toEqual(['invalid', 'invalid', 'invalid']);
  });

  it('no policy: unchanged (no per-request options, no events)', async () => {
    const { provider, create } = setup(async () => reply('{"ok":true}'));
    const r = await provider.completeStructured(base);
    expect(r.attempts).toBe(1);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]).toHaveLength(1);
  });
});
