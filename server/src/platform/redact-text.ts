/**
 * Pure text redaction for Mason CLI output (stderr tail, stdout excerpt, board DTO strings).
 * Patterns follow flow-engine src/contracts/redact.ts plus extra token shapes and e-mails.
 */
const PATTERNS: Array<[RegExp, string]> = [
  // PEM first: the block may contain anything
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[REDACTED]'],
  [/gh[pousr]_[A-Za-z0-9]{20,}/g, '[REDACTED]'],
  [/github_pat_[A-Za-z0-9_]{20,}/g, '[REDACTED]'],
  [/x-access-token:[^@\s]+/g, '[REDACTED]'],
  [/([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^@\s]+@/gi, '$1[REDACTED]@'],
  [/Bearer\s+[A-Za-z0-9._~+/=-]+/g, '[REDACTED]'],
  [/Basic\s+[A-Za-z0-9+/=]{8,}/g, '[REDACTED]'],
  [/AccountKey=[^;\s]+/g, '[REDACTED]'],
  [/ATATT[A-Za-z0-9_=-]{20,}/g, '[REDACTED]'],
  // JWT: three base64url parts, the header starts with eyJ (= `{"`)
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '[REDACTED]'],
  // not inside a word or a dashed name: "task-board" and "a-sk-b-c" paths are not keys
  [/(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{10,}/g, '[REDACTED]'],
  [/\bxox[a-z]-[A-Za-z0-9-]{10,}/g, '[REDACTED]'],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, '[REDACTED]'],
  [/([?&]sig=)[^&\s"']+/gi, '$1[REDACTED]'],
  [/\b([A-Za-z0-9_]*(?:key|token|secret|password|pwd))(\s*[=:]\s*)[^\s;,"']+/gi, '$1$2[REDACTED]'],
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g, '[REDACTED]'],
];

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0009\u000B-\u001F\u007F]/g;

function clean(input: string): string {
  let out = String(input ?? '').replace(CONTROL, '');
  for (const [re, to] of PATTERNS) out = out.replace(re, to);
  return out;
}

function limit(maxChars: number): number {
  return Number.isNaN(maxChars) ? 0 : Math.max(0, maxChars);
}

/** Redact secrets, drop control chars (keeps `\n`), keep the LAST `maxChars` chars (`...` marker inside the limit). */
export function redactText(input: string, maxChars: number): string {
  const out = clean(input);
  const max = limit(maxChars);
  if (out.length <= max) return out;
  if (max <= 3) return '.'.repeat(max);
  return '...' + out.slice(out.length - (max - 3));
}

/** Redact like `redactText`, but keep the FIRST `maxChars` chars (stdout excerpt). */
export function excerptHead(input: string, maxChars: number): string {
  const out = clean(input);
  const max = limit(maxChars);
  if (out.length <= max) return out;
  if (max <= 3) return '.'.repeat(max);
  return out.slice(0, max - 3) + '...';
}
