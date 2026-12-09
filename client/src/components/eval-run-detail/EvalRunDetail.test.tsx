import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../messages/en/eval.json";
import type { EvalExecutionResult, EvalRunDetail } from "@devdigest/shared/contracts/eval-pipeline";
import { EvalRunDetailView } from "./EvalRunDetailView";

afterEach(cleanup);

const ex = (case_id: string, trial: number, over: Partial<EvalExecutionResult> = {}): EvalExecutionResult => ({
  case_id,
  case_name: `case-${case_id}`,
  trial,
  findings: [],
  expectations: [{ id: "e1", kind: "must_find", hit: true }],
  dropped: 0,
  recall: 1,
  precision: null,
  grounding_pass_rate: null,
  pass: true,
  cost_usd: null,
  duration_ms: 1,
  error: null,
  ...over,
});

const run = {
  status: "partial",
  error: null,
  model: "gpt-4.1",
  prompt_version_label: "v3",
  dataset_version: 2,
  trials: 2,
  cost_usd: null,
  duration_ms: 4200,
  metrics: { recall: 0.5, precision: null, grounding_pass_rate: null, invalid_citations: 1, cases_passed: 1, cases_total: 2 },
  results: [
    ex("a", 1),
    ex("a", 2),
    ex("b", 1),
    ex("b", 2, { pass: false, error: "timeout" }),
  ],
} as unknown as EvalRunDetail;

describe("EvalRunDetailView", () => {
  it("rolls trials into one outcome per case; null -> -", () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        <EvalRunDetailView run={run} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Partial");
    expect(screen.getByText("Pass")).toBeInTheDocument();
    expect(screen.getByText("Error")).toBeInTheDocument(); // error beats pass across trials
    expect(screen.getByText("timeout")).toBeInTheDocument();
    expect(screen.getByText("4.2s")).toBeInTheDocument();
  });
});
