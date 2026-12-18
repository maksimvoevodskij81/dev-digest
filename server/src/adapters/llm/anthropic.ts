import Anthropic from '@anthropic-ai/sdk';
import { transformJSONSchema } from '@anthropic-ai/sdk/lib/transform-json-schema.js';
import type {
  LLMProvider,
  ModelInfo,
  CompletionRequest,
  CompletionResult,
  StructuredRequest,
  StructuredResult,
  StructuredPolicy,
  ChatMessage,
} from '@devdigest/shared';
import { withRetry, withTimeout } from '../../platform/resilience.js';
import { toJsonSchema, parseWithRepair } from '../../platform/structured.js';
import { estimateCost } from './pricing.js';
import { ExternalServiceError } from '../../platform/errors.js';

// Current Claude models think before answering (adaptive thinking is on by
// default and its tokens count toward max_tokens), so both limits are wider
// than the old 60 s / 4096 that fit non-thinking models.
const DEFAULT_TIMEOUT = 120_000;
const DEFAULT_MAX_TOKENS = 16_000;

/** Anthropic has no embeddings API; embeddings come from the OpenAI Embedder. */
function splitSystem(messages: ChatMessage[]): {
  system: string;
  rest: Anthropic.MessageParam[];
} {
  const system = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');
  const rest = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));
  return { system, rest };
}

/**
 * toJsonSchema (zod -> OpenAI response format) puts shared parts under draft-07
 * `definitions` with `#/definitions/...` refs. The SDK's transformJSONSchema
 * keeps only `$defs`, so without this rename the API rejects the schema with
 * "Reference to non-existent definition".
 */
export function toDefsSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const { definitions, ...rest } = schema;
  if (definitions === undefined) return schema;
  const renamed = JSON.parse(
    JSON.stringify({ ...rest, $defs: definitions }).replaceAll('"#/definitions/', '"#/$defs/'),
  );
  return renamed as Record<string, unknown>;
}

/** Concatenated text blocks (thinking blocks are skipped). */
function textOf(res: Anthropic.Message): string {
  return res.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
}

/**
 * Stop reasons a reprompt cannot fix: a refusal, or an answer cut by the token
 * limit (re-asking with the same limit cuts it again). Fail loudly instead.
 */
function assertUsableStop(res: Anthropic.Message): void {
  if (res.stop_reason === 'refusal') {
    throw new ExternalServiceError('Anthropic declined the request (stop_reason: refusal)');
  }
  if (res.stop_reason === 'max_tokens') {
    throw new ExternalServiceError(
      'Anthropic output hit max_tokens before the JSON was complete; raise maxTokens',
    );
  }
}

/**
 * Anthropic LLMProvider (SDK 1.x, API version 2026-10-21).
 * - listModels: dynamic via GET /models.
 * - completeStructured: JSON outputs (`output_config.format` with our JSON
 *   schema), parse the text answer, Zod validate + reprompt. Forced tool use
 *   (`tool_choice: tool`) is NOT used: Opus 5.5 / Sonnet 5.5 / Fable 5.1+ reject it.
 * - No `temperature`: API version 2026-10-21 rejects sampling params on every
 *   model, so `req.temperature` is ignored here (other providers still use it).
 * - embed: NOT supported (throws) — use the OpenAI Embedder for vectors.
 */
export class AnthropicProvider implements LLMProvider {
  readonly id = 'anthropic' as const;
  private client: Anthropic;

  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey });
  }

  async listModels(): Promise<ModelInfo[]> {
    return withRetry(async () => {
      const res = await this.client.models.list();
      return res.data.map((m) => ({
        id: m.id,
        provider: 'anthropic' as const,
        label: m.display_name,
      }));
    });
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    return withRetry(() => withTimeout(this.doComplete(req), req.timeoutMs ?? DEFAULT_TIMEOUT));
  }

  private async doComplete(req: CompletionRequest): Promise<CompletionResult> {
    const { system, rest } = splitSystem(req.messages);
    const res = await this.client.messages.create({
      model: req.model,
      system: system || undefined,
      messages: rest,
      max_tokens: req.maxTokens ?? DEFAULT_MAX_TOKENS,
    });
    if (res.stop_reason === 'refusal') {
      throw new ExternalServiceError('Anthropic declined the request (stop_reason: refusal)');
    }
    const tokensIn = res.usage.input_tokens;
    const tokensOut = res.usage.output_tokens;
    return {
      text: textOf(res),
      model: req.model,
      tokensIn,
      tokensOut,
      costUsd: estimateCost(req.model, tokensIn, tokensOut),
    };
  }

  /** One structured request body; the schema is made API-compatible by the SDK helper. */
  private structuredBody<T>(
    req: StructuredRequest<T>,
    chat: ChatMessage[],
    schema: Record<string, unknown>,
  ): Anthropic.MessageCreateParamsNonStreaming {
    const { system, rest } = splitSystem(chat);
    return {
      model: req.model,
      system: system || undefined,
      messages: rest,
      max_tokens: req.maxTokens ?? DEFAULT_MAX_TOKENS,
      output_config: { format: { type: 'json_schema', schema } },
    };
  }

  /** Our zod-derived schema minus what structured outputs reject (min/max, lengths...). */
  private apiSchema<T>(req: StructuredRequest<T>): Record<string, unknown> {
    const jsonSchema = toJsonSchema(req.schema, req.schemaName);
    return transformJSONSchema(toDefsSchema(jsonSchema.schema)) as Record<string, unknown>;
  }

  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    if (req.policy) return this.completeStructuredWithPolicy(req, req.policy);
    const schema = this.apiSchema(req);
    const maxRetries = req.maxRetries ?? 2;
    const chat: ChatMessage[] = [...req.messages];
    let tokensIn = 0;
    let tokensOut = 0;
    let lastRaw = '';

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      const body = this.structuredBody(req, chat, schema);
      const res = await withRetry(() =>
        withTimeout(this.client.messages.create(body), req.timeoutMs ?? DEFAULT_TIMEOUT),
      );
      tokensIn += res.usage.input_tokens;
      tokensOut += res.usage.output_tokens;
      assertUsableStop(res);

      lastRaw = textOf(res);
      const parsed = parseWithRepair(req.schema, lastRaw);
      if (parsed.ok) {
        return {
          data: parsed.data,
          model: req.model,
          tokensIn,
          tokensOut,
          costUsd: estimateCost(req.model, tokensIn, tokensOut),
          raw: lastRaw,
          attempts: attempt,
        };
      }
      // Replay the answer as plain assistant text (never the raw content: it can
      // hold thinking blocks), then ask for a fix.
      chat.push({ role: 'assistant', content: lastRaw || '{}' });
      chat.push({ role: 'user', content: parsed.repromptMessage });
    }

    throw new ExternalServiceError('Anthropic structured output failed schema validation', {
      raw: lastRaw,
    });
  }

  /** Opt-in path: per-call transport retries, deadline, request guard, attempt log. */
  private async completeStructuredWithPolicy<T>(
    req: StructuredRequest<T>,
    policy: StructuredPolicy,
  ): Promise<StructuredResult<T>> {
    const schema = this.apiSchema(req);
    const maxRetries = req.maxRetries ?? 2;
    const chat: ChatMessage[] = [...req.messages];
    const deadline = policy.deadlineMs !== undefined ? Date.now() + policy.deadlineMs : undefined;
    let tokensIn = 0;
    let tokensOut = 0;
    let lastRaw = '';

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      const remaining = deadline !== undefined ? deadline - Date.now() : undefined;
      if (remaining !== undefined && remaining <= 0) {
        throw new ExternalServiceError('deadline exceeded');
      }
      policy.beforeRequest?.(chat, attempt);

      const timeout = remaining ?? req.timeoutMs ?? DEFAULT_TIMEOUT;
      const body = this.structuredBody(req, chat, schema);
      let res: Anthropic.Message;
      try {
        if (policy.transportRetries === 0) {
          res = await this.client.messages.create(body, { maxRetries: 0, timeout });
        } else {
          res = await withRetry(
            () => withTimeout(this.client.messages.create(body), timeout),
            policy.transportRetries !== undefined ? { retries: policy.transportRetries } : {},
          );
        }
      } catch (err) {
        policy.onAttempt?.({
          attempt,
          outcome: 'error',
          tokensIn: 0,
          tokensOut: 0,
          error: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
      const aIn = res.usage.input_tokens;
      const aOut = res.usage.output_tokens;
      tokensIn += aIn;
      tokensOut += aOut;
      try {
        assertUsableStop(res);
      } catch (err) {
        policy.onAttempt?.({
          attempt,
          outcome: 'error',
          tokensIn: aIn,
          tokensOut: aOut,
          error: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }

      lastRaw = textOf(res);
      const parsed = parseWithRepair(req.schema, lastRaw);
      if (parsed.ok) {
        policy.onAttempt?.({ attempt, outcome: 'valid', tokensIn: aIn, tokensOut: aOut });
        return {
          data: parsed.data,
          model: req.model,
          tokensIn,
          tokensOut,
          costUsd: estimateCost(req.model, tokensIn, tokensOut),
          raw: lastRaw,
          attempts: attempt,
        };
      }
      policy.onAttempt?.({ attempt, outcome: 'invalid', tokensIn: aIn, tokensOut: aOut });
      chat.push({ role: 'assistant', content: lastRaw || '{}' });
      chat.push({ role: 'user', content: parsed.repromptMessage });
    }

    throw new ExternalServiceError('Anthropic structured output failed schema validation', {
      raw: lastRaw,
    });
  }

  async embed(): Promise<number[][]> {
    throw new ExternalServiceError(
      'Anthropic does not provide embeddings; use the OpenAI Embedder.',
    );
  }
}
