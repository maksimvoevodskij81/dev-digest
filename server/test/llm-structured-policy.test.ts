import { describe, it, expect, vi, afterEach } from 'vitest';
import { z } from 'zod';
import type { ChatMessage, StructuredAttempt, StructuredPolicy } from '@devdigest/shared';
import { OpenAIProvider } from '../src/adapters/llm/openai.js';
import { AnthropicProvider } from '../src/adapters/llm/anthropic.js';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { ExternalServiceError } from '../src/platform/errors.js';

const Schema = z.object({ answer: z.string() });
const messages: ChatMessage[] = [
  { role: 'system', content: 'sys' },
  { role: 'user', content: 'hi' },
];
const base = { model: 'gpt-4.1', schema: Schema, schemaName: 'Answer', messages };

const oaiRes = (content: string) => ({
  choices: [{ message: { content } }],
  usage: { prompt_tokens: 10, completion_tokens: 5 },
});
// JSON outputs: the answer comes back as a text block (no tool_use).
const antRes = (input: unknown) => ({
  content: [{ type: 'text', text: JSON.stringify(input) }],
  stop_reason: 'end_turn',
  usage: { input_tokens: 10, output_tokens: 5 },
});
const serverError = () => Object.assign(new Error('boom'), { status: 500 });

function openai(create: ReturnType<typeof vi.fn>) {
  const p = new OpenAIProvider('k');
  (p as unknown as { client: unknown }).client = { chat: { completions: { create } } };
  return p;
}
function anthropic(create: ReturnType<typeof vi.fn>) {
  const p = new AnthropicProvider('k');
  (p as unknown as { client: unknown }).client = { messages: { create } };
  return p;
}

function track() {
  const attempts: StructuredAttempt[] = [];
  const seen: { attempt: number; messages: ChatMessage[] }[] = [];
  const policy: StructuredPolicy = {
    transportRetries: 0,
    deadlineMs: 60_000,
    beforeRequest: (m, attempt) => seen.push({ attempt, messages: [...m] }),
    onAttempt: (a) => attempts.push(a),
  };
  return { attempts, seen, policy };
}

afterEach(() => vi.useRealTimers());

const adapters = [
  {
    name: 'openai',
    make: (create: ReturnType<typeof vi.fn>) => openai(create),
    valid: () => oaiRes('{"answer":"ok"}'),
    invalid: () => oaiRes('{"nope":1}'),
  },
  {
    name: 'anthropic',
    make: (create: ReturnType<typeof vi.fn>) => anthropic(create),
    valid: () => antRes({ answer: 'ok' }),
    invalid: () => antRes({ nope: 1 }),
  },
];

describe.each(adapters)('$name completeStructured policy', ({ make, valid, invalid }) => {
  it('valid first output: 1 call with maxRetries 0, attempts 1', async () => {
    const create = vi.fn().mockResolvedValue(valid());
    const { attempts, policy } = track();
    const out = await make(create).completeStructured({ ...base, policy });
    expect(out.attempts).toBe(1);
    expect(out.data).toEqual({ answer: 'ok' });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]![1]).toMatchObject({ maxRetries: 0 });
    expect(create.mock.calls[0]![1].timeout).toBeLessThanOrEqual(60_000);
    expect(attempts).toEqual([{ attempt: 1, outcome: 'valid', tokensIn: 10, tokensOut: 5 }]);
  });

  it('repair: invalid then valid, onAttempt invalid#1 valid#2, beforeRequest saw repair text', async () => {
    const create = vi.fn().mockResolvedValueOnce(invalid()).mockResolvedValueOnce(valid());
    const { attempts, seen, policy } = track();
    const out = await make(create).completeStructured({ ...base, policy });
    expect(out.attempts).toBe(2);
    expect(out.tokensIn).toBe(20);
    expect(create).toHaveBeenCalledTimes(2);
    expect(attempts.map((a) => [a.attempt, a.outcome])).toEqual([
      [1, 'invalid'],
      [2, 'valid'],
    ]);
    expect(seen).toHaveLength(2);
    expect(seen[0]!.messages).toHaveLength(2);
    expect(seen[1]!.messages).toHaveLength(4);
    expect(seen[1]!.messages[3]!.role).toBe('user');
    expect(seen[1]!.messages[3]!.content.length).toBeGreaterThan(0);
  });

  it('no transport retry: a 500 with transportRetries 0 is 1 call + onAttempt error#1', async () => {
    const create = vi.fn().mockRejectedValue(serverError());
    const { attempts, policy } = track();
    await expect(make(create).completeStructured({ ...base, policy })).rejects.toThrow('boom');
    expect(create).toHaveBeenCalledTimes(1);
    expect(attempts).toEqual([
      { attempt: 1, outcome: 'error', tokensIn: 0, tokensOut: 0, error: 'boom' },
    ]);
  });

  it('budget guard: a throwing beforeRequest sends 0 requests and propagates unchanged', async () => {
    const create = vi.fn().mockResolvedValue(valid());
    const boom = new Error('over budget');
    const { attempts, policy } = track();
    policy.beforeRequest = () => {
      throw boom;
    };
    await expect(make(create).completeStructured({ ...base, policy })).rejects.toBe(boom);
    expect(create).not.toHaveBeenCalled();
    expect(attempts).toEqual([]);
  });

  it('guard on the repair request: attempt 1 goes out, attempt 2 is blocked', async () => {
    const create = vi.fn().mockResolvedValue(invalid());
    const { policy } = track();
    policy.beforeRequest = (_m, attempt) => {
      if (attempt === 2) throw new Error('repair too big');
    };
    await expect(make(create).completeStructured({ ...base, policy })).rejects.toThrow(
      'repair too big',
    );
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('deadline: an exhausted deadline sends no request', async () => {
    const create = vi.fn().mockResolvedValue(valid());
    const { policy } = track();
    policy.deadlineMs = 0;
    const err = await make(create)
      .completeStructured({ ...base, policy })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ExternalServiceError);
    expect((err as Error).message).toBe('deadline exceeded');
    expect(create).not.toHaveBeenCalled();
  });

  it('deadline: no further call once it runs out between attempts', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(0);
    const create = vi.fn().mockImplementation(async () => {
      vi.setSystemTime(5_000); // the first request "takes" 5 s
      return invalid();
    });
    const { policy } = track();
    policy.deadlineMs = 1_000;
    await expect(make(create).completeStructured({ ...base, policy })).rejects.toThrow(
      'deadline exceeded',
    );
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('exhausted repairs fail with a schema-validation error (maxRetries + 1 requests)', async () => {
    const create = vi.fn().mockResolvedValue(invalid());
    const { attempts, policy } = track();
    await expect(
      make(create).completeStructured({ ...base, maxRetries: 2, policy }),
    ).rejects.toThrow('failed schema validation');
    expect(create).toHaveBeenCalledTimes(3);
    expect(attempts.map((a) => a.outcome)).toEqual(['invalid', 'invalid', 'invalid']);
  });

  it('without policy: a 500 is retried (withRetry) and no per-request options are passed', async () => {
    const create = vi.fn().mockRejectedValueOnce(serverError()).mockResolvedValueOnce(valid());
    const out = await make(create).completeStructured({ ...base });
    expect(out.attempts).toBe(1);
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0]).toHaveLength(1);
  });
});

describe('anthropic policy repair turn', () => {
  it('replays the invalid output as assistant text, system stays separate', async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce(antRes({ nope: 1 }))
      .mockResolvedValueOnce(antRes({ answer: 'ok' }));
    await anthropic(create).completeStructured({ ...base, policy: track().policy });
    const second = create.mock.calls[1]![0];
    expect(second.system).toBe('sys');
    expect(second.messages[1]).toEqual({ role: 'assistant', content: '{"nope":1}' });
  });
});

describe('MockLLMProvider structuredSequence', () => {
  it('invalid then valid: attempts 2, events, repair messages recorded', async () => {
    const mock = new MockLLMProvider('openai', {
      structuredSequence: [{ nope: 1 }, { answer: 'ok' }],
    });
    const { attempts, seen, policy } = track();
    const out = await mock.completeStructured({ ...base, policy });
    expect(out.attempts).toBe(2);
    expect(out.data).toEqual({ answer: 'ok' });
    expect(attempts.map((a) => a.outcome)).toEqual(['invalid', 'valid']);
    expect(seen[1]!.messages).toHaveLength(4);
    expect(mock.requests.map((r) => r.length)).toEqual([2, 4]);
  });

  it('runs out of sequence -> failed schema validation', async () => {
    const mock = new MockLLMProvider('openai', { structuredSequence: [{ nope: 1 }] });
    await expect(mock.completeStructured({ ...base })).rejects.toThrow('failed schema validation');
  });

  it('honours a throwing beforeRequest (no request recorded)', async () => {
    const mock = new MockLLMProvider('openai', { structuredSequence: [{ answer: 'ok' }] });
    const { policy } = track();
    policy.beforeRequest = () => {
      throw new Error('over budget');
    };
    await expect(mock.completeStructured({ ...base, policy })).rejects.toThrow('over budget');
    expect(mock.requests).toHaveLength(0);
  });

  it('without structuredSequence the mock behaves as before', async () => {
    const mock = new MockLLMProvider('openai', { structured: { answer: 'x' } });
    const out = await mock.completeStructured({ ...base });
    expect(out.attempts).toBe(1);
    expect(out.data).toEqual({ answer: 'x' });
  });
});
