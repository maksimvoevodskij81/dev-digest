import { ERROR_MESSAGE_MAX_CHARS } from './constants.js';

const KEY_PATTERNS: RegExp[] = [
  /sk-[A-Za-z0-9_-]{6,}/g, // sk-..., sk-live..., sk-or-v1-...
  /Bearer\s+[A-Za-z0-9._~+/=-]+/gi,
  /(api[_-]?key|token|secret)(\s*[=:]\s*)["']?[^\s"',;]+["']?/gi,
];

/**
 * Error text that is safe to log or store (AC-73): keys masked, lines copied from untrusted
 * texts (diff, PR body, prompts) dropped, first remaining line only, <= 200 chars.
 */
export function safeErrorMessage(err: unknown, untrusted: readonly string[] = []): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : 'Unknown error';
  const forbidden = new Set<string>();
  for (const text of untrusted) {
    for (const line of text.split('\n')) {
      const t = line.trim();
      if (t.length >= 3) forbidden.add(t);
    }
  }
  const kept = raw
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !forbidden.has(l))
    .filter((l) => ![...forbidden].some((f) => f.length >= 8 && l.includes(f)));
  let first = kept[0] ?? 'Execution failed';
  first = first
    .replace(KEY_PATTERNS[0]!, '***')
    .replace(KEY_PATTERNS[1]!, 'Bearer ***')
    .replace(KEY_PATTERNS[2]!, '$1$2***');
  return first.length > ERROR_MESSAGE_MAX_CHARS ? `${first.slice(0, ERROR_MESSAGE_MAX_CHARS - 1)}…` : first;
}
