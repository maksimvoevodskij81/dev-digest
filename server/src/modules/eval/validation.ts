import type { EvalExpectation, EvalExpectedOutput } from '@devdigest/shared/contracts/eval-pipeline.js';
import { CASE_NAME_MAX_CHARS } from './constants.js';
import { filesInDiff, newSideLines, parseUnifiedDiff } from './diff.js';

export interface CaseValidationInput {
  name: string;
  diff: string;
  expected: EvalExpectedOutput;
}

function overlaps(a: EvalExpectation, b: EvalExpectation): boolean {
  return a.file === b.file && a.start_line <= b.end_line && b.start_line <= a.end_line;
}

/**
 * Why `exp` is not inside the diff (AC-10), or null when it is.
 * Range checks (start > end, line < 1) are reported by validateCase, not here.
 */
export function expectationOutsideDiff(
  diff: ReturnType<typeof parseUnifiedDiff>,
  exp: Pick<EvalExpectation, 'file' | 'start_line' | 'end_line'>,
): string | null {
  if (!filesInDiff(diff).includes(exp.file)) return `file ${exp.file} is not in the diff`;
  const lines = newSideLines(diff, exp.file);
  for (let n = exp.start_line; n <= exp.end_line; n++) {
    if (lines.has(n)) return null;
  }
  return `lines ${exp.start_line}-${exp.end_line} of ${exp.file} are not inside any hunk of the diff`;
}

/**
 * AC-16: every reason the case is rejected (422). Empty array = valid.
 * `existingNames` = other case names of the same owner (caller excludes the case being edited).
 */
export function validateCase(input: CaseValidationInput, existingNames: readonly string[] = []): string[] {
  const reasons: string[] = [];
  const name = input.name.trim();
  if (!name) reasons.push('Name is empty');
  else if (existingNames.some((n) => n.trim().toLowerCase() === name.toLowerCase())) {
    reasons.push(`Name "${name}" is already used by another case of this owner`);
  }

  const diff = parseUnifiedDiff(input.diff);
  const diffOk = diff.files.length > 0;
  if (!diffOk) reasons.push('Diff cannot be parsed or contains no file');

  const { expectations, strict } = input.expected;
  if (expectations.length === 0 && !strict) reasons.push('Case has no expectation and is not strict');

  for (const e of expectations) {
    const label = `Expectation ${e.file}:${e.start_line}-${e.end_line}`;
    if (e.start_line < 1 || e.end_line < 1) {
      reasons.push(`${label}: line numbers must be >= 1`);
      continue;
    }
    if (e.start_line > e.end_line) {
      reasons.push(`${label}: start line is after end line`);
      continue;
    }
    if (!diffOk) continue;
    const outside = expectationOutsideDiff(diff, e);
    if (outside) reasons.push(`${label}: ${outside}`);
  }

  const found = expectations.filter((e) => e.kind === 'must_find');
  const notFlag = expectations.filter((e) => e.kind === 'must_not_flag');
  for (const f of found) {
    for (const n of notFlag) {
      if (overlaps(f, n)) {
        reasons.push(`must_find and must_not_flag overlap in ${f.file}:${Math.max(f.start_line, n.start_line)}`);
      }
    }
  }
  return reasons;
}

/** Kebab-case case name from a finding title, <= 60 chars, no leading/trailing dash. */
export function caseNameFromTitle(title: string): string {
  const kebab = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return kebab.slice(0, CASE_NAME_MAX_CHARS).replace(/-+$/g, '');
}
