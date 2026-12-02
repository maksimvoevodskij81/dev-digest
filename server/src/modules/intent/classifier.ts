import { Intent } from '@devdigest/shared';
import type { ChatMessage, LLMProvider, UnifiedDiff } from '@devdigest/shared';
import {
  buildIntentMessages,
  hunkHeadersByFile,
  tokenSavings,
  type ResolvedReference,
  type TokenSavings,
} from './helpers.js';

export interface ClassifyIntentOptions {
  title: string;
  body: string | null;
  references: ResolvedReference[];
  diff: UnifiedDiff;
  llm: LLMProvider;
  model: string;
  countTokens: (s: string) => number;
}

export interface ClassifyIntentResult {
  intent: Intent;
  savings: TokenSavings;
  messages: ChatMessage[];
}

/** Deterministic, never-empty summary used when the model returns a blank `intent` (R9). */
function fallbackIntentText(title: string, fileCount: number): string {
  const t = title.trim() || 'Untitled pull request';
  return `"${t}" (${fileCount} changed file${fileCount === 1 ? '' : 's'})`;
}

/**
 * One structured LLM call. Input is title + body + references + hunk headers only (no code lines).
 * Does not log and does not catch LLM errors - the service owns both.
 */
export async function classifyIntent(opts: ClassifyIntentOptions): Promise<ClassifyIntentResult> {
  const files = hunkHeadersByFile(opts.diff);
  const messages = buildIntentMessages({
    title: opts.title,
    body: opts.body,
    references: opts.references,
    files,
  });

  const res = await opts.llm.completeStructured({
    model: opts.model,
    schema: Intent,
    schemaName: 'Intent',
    messages,
    temperature: 0.1,
  });

  const savings = tokenSavings(
    opts.diff.raw,
    messages.map((m) => m.content).join('\n'),
    opts.countTokens,
  );

  const data = res.data;
  const intent: Intent = data.intent.trim()
    ? data
    : { ...data, intent: fallbackIntentText(opts.title, files.length || opts.diff.files.length) };

  return { intent, savings, messages };
}
