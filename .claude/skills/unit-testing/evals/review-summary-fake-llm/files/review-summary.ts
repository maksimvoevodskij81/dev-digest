import type { LlmProvider } from './llm';

export interface Finding {
  file: string;
  line: number;
  severity: 'critical' | 'warning' | 'info';
  message: string;
}

export interface ReviewSummary {
  verdict: 'approve' | 'request_changes';
  headline: string;
  counts: Record<Finding['severity'], number>;
  generatedAt: string;
}

export async function summarizeReview(llm: LlmProvider, findings: Finding[]): Promise<ReviewSummary> {
  const counts = { critical: 0, warning: 0, info: 0 };
  for (const f of findings) counts[f.severity]++;
  const prompt = `Write one short headline for a code review with ${findings.length} findings:\n` +
    findings.map((f) => `- [${f.severity}] ${f.file}:${f.line} ${f.message}`).join('\n');
  const raw = await llm.complete(prompt);
  let headline: string;
  try {
    const parsed = JSON.parse(raw) as { headline?: unknown };
    if (typeof parsed.headline !== 'string' || parsed.headline.trim() === '') throw new Error('no headline');
    headline = parsed.headline.trim();
  } catch {
    headline = `${findings.length} finding(s)`;
  }
  return {
    verdict: counts.critical > 0 ? 'request_changes' : 'approve',
    headline,
    counts,
    generatedAt: new Date().toISOString(),
  };
}
