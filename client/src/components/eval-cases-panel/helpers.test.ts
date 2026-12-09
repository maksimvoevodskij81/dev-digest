import { describe, it, expect } from "vitest";
import type { EvalCaseDetail } from "@devdigest/shared/contracts/eval-pipeline";
import { caseLabel, caseRowState, summarize, EMPTY_LABEL } from "./helpers";

const mk = (over: Partial<EvalCaseDetail> = {}): EvalCaseDetail =>
  ({
    id: "c1",
    name: "n",
    status: "active",
    expected: { expectations: [], strict: false },
    last_result: null,
    ...over,
  }) as unknown as EvalCaseDetail;

const exp = (kind: "must_find" | "must_not_flag", severity: string | null = "critical", category: string | null = "security") =>
  ({ id: "e", kind, file: "a.ts", start_line: 1, end_line: 1, severity, category, note: null }) as never;

describe("eval cases panel helpers", () => {
  it("strict label empty [] when no must_find", () => {
    // a strict case that expects nothing gets the "empty []" label
    expect(caseLabel(mk({ expected: { expectations: [], strict: true } }))).toBe(EMPTY_LABEL);
    // the first expectation gives severity and category
    expect(caseLabel(mk({ expected: { expectations: [exp("must_find")], strict: true } }))).toBe("CRITICAL · security");
    // not strict and no expectations: no label
    expect(caseLabel(mk())).toBeNull();
  });

  it("row state: draft, never, pass, fail, error", () => {
    const r = (over: object) => ({ run_id: "r", ran_at: "", pass: true, expected_must_find: 1, got_findings: 1, error: null, ...over });
    expect(caseRowState(mk({ status: "draft" }))).toBe("draft");
    expect(caseRowState(mk())).toBe("never");
    expect(caseRowState(mk({ last_result: r({}) }))).toBe("pass");
    expect(caseRowState(mk({ last_result: r({ pass: false }) }))).toBe("fail");
    expect(caseRowState(mk({ last_result: r({ error: "timeout" }) }))).toBe("error");
  });

  it("summary counts only active cases", () => {
    const pass = { run_id: "r", ran_at: "", pass: true, expected_must_find: 1, got_findings: 1, error: null };
    expect(summarize([mk({ last_result: pass }), mk(), mk({ status: "draft", last_result: pass })])).toEqual({ passed: 1, total: 2 });
  });
});
