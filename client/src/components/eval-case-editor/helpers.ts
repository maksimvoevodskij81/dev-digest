/* Pure helpers of the Case Editor: client copy of the server diff parse + AC-10 check,
   expected-output building, form-state init. No React. */
import {
  EvalExpectedOutput,
  type EvalCaseDetail,
  type EvalCaseDraft,
  type EvalExpectation,
} from "@devdigest/shared/contracts/eval-pipeline";

/** file -> new-side line numbers covered by a hunk (context + added lines). */
export type DiffCoverage = Map<string, Set<number>>;

/** Same rules as the server `parseUnifiedDiff` (new-side lines of every hunk). */
export function parseDiffCoverage(raw: string): DiffCoverage {
  const out: DiffCoverage = new Map();
  let file = "";
  let inHunk = false;
  let cursor = 0;
  for (const line of raw.split("\n")) {
    if (line.startsWith("diff --git")) {
      file = "";
      inHunk = false;
      continue;
    }
    if (line.startsWith("+++ ")) {
      const p = line.slice(4).replace(/^b\//, "").trim();
      if (p !== "/dev/null") file = p;
      if (file && !out.has(file)) out.set(file, new Set());
      inHunk = false;
      continue;
    }
    if (line.startsWith("--- ")) continue;
    const hh = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hh) {
      cursor = Number(hh[1]);
      inHunk = true;
      continue;
    }
    if (!file || !inHunk) continue;
    if (line.startsWith("-") && !line.startsWith("---")) continue;
    out.get(file)?.add(cursor);
    cursor++;
  }
  return out;
}

export type OutsideReason = { kind: "file"; file: string } | { kind: "lines" } | { kind: "range" };

/** AC-10: why an expectation is not inside the diff, or null. */
export function expectationProblem(
  cov: DiffCoverage,
  e: Pick<EvalExpectation, "file" | "start_line" | "end_line">,
): OutsideReason | null {
  if (!Number.isInteger(e.start_line) || !Number.isInteger(e.end_line) || e.start_line < 1 || e.end_line < e.start_line) {
    return { kind: "range" };
  }
  const lines = cov.get(e.file);
  if (!lines) return { kind: "file", file: e.file };
  for (let n = e.start_line; n <= e.end_line; n++) if (lines.has(n)) return null;
  return { kind: "lines" };
}

/** Indexes of expectations that point outside the diff / have a bad range. */
export function outsideDiffIndexes(cov: DiffCoverage, exps: readonly EvalExpectation[]): number[] {
  const out: number[] = [];
  exps.forEach((e, i) => {
    if (expectationProblem(cov, e)) out.push(i);
  });
  return out;
}

export function buildExpected(expectations: EvalExpectation[], strict: boolean): EvalExpectedOutput {
  return { expectations, strict };
}

/** Read-only JSON view + validity against the shared contract. */
export function expectedJson(expected: EvalExpectedOutput): { text: string; valid: boolean } {
  return {
    text: JSON.stringify(expected, null, 2),
    valid: EvalExpectedOutput.safeParse(expected).success,
  };
}

export function newExpectation(id: string, file: string): EvalExpectation {
  return { id, kind: "must_find", file, start_line: 1, end_line: 1, severity: null, category: null, note: null };
}

/** Draft warnings are server texts: map the two known ones to i18n, show the rest as plain text. */
export type ParsedWarning =
  | { kind: "reduced"; file: string }
  | { kind: "noFiles" }
  | { kind: "text"; text: string };

export function parseWarning(w: string): ParsedWarning {
  const m = w.match(/^Diff reduced to (.+) \(PR diff too large\)$/);
  if (m?.[1]) return { kind: "reduced", file: m[1] };
  if (w.startsWith("No files for this PR yet")) return { kind: "noFiles" };
  return { kind: "text", text: w };
}

export interface FormInit {
  name: string;
  diff: string;
  prTitle: string;
  prBody: string;
  expectations: EvalExpectation[];
  strict: boolean;
  notes: string;
}

export const EMPTY_INIT: FormInit = {
  name: "",
  diff: "",
  prTitle: "",
  prBody: "",
  expectations: [],
  strict: false,
  notes: "",
};

export function initFrom(src: EvalCaseDetail | EvalCaseDraft | undefined): FormInit {
  if (!src) return EMPTY_INIT;
  return {
    name: src.name,
    diff: src.input_diff,
    prTitle: src.pr_meta.title,
    prBody: src.pr_meta.body,
    expectations: src.expected.expectations,
    strict: src.expected.strict,
    notes: src.notes ?? "",
  };
}
