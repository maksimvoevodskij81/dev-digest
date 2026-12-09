/* Pure helpers for the eval cases panel (no React). */
import type { EvalCaseDetail } from "@devdigest/shared/contracts/eval-pipeline";

/** Label of a strict case that expects nothing (design 05). A data notation, not UI prose. */
export const EMPTY_LABEL = "empty []";

export type CaseRowState = "draft" | "never" | "pass" | "fail" | "error";

export function caseRowState(c: EvalCaseDetail): CaseRowState {
  if (c.status === "draft") return "draft";
  const r = c.last_result;
  if (!r) return "never";
  if (r.error) return "error";
  return r.pass ? "pass" : "fail";
}

/** "CRITICAL · security" from the first expectation; "empty []" for a strict case with no must_find. */
export function caseLabel(c: EvalCaseDetail): string | null {
  const exps = c.expected.expectations;
  if (c.expected.strict && !exps.some((e) => e.kind === "must_find")) return EMPTY_LABEL;
  const first = exps[0];
  if (!first) return null;
  const parts = [first.severity?.toUpperCase(), first.category].filter((p): p is string => !!p);
  return parts.length ? parts.join(" · ") : null;
}

/** Drafts never run, so they are not part of the "x of y passing" summary. */
export function summarize(cases: EvalCaseDetail[]): { passed: number; total: number } {
  const active = cases.filter((c) => c.status === "active");
  return { passed: active.filter((c) => caseRowState(c) === "pass").length, total: active.length };
}
