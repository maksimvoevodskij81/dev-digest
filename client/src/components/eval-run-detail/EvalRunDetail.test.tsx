import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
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

  const view = (r: unknown) =>
    render(
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        <EvalRunDetailView run={r as EvalRunDetail} />
      </NextIntlClientProvider>,
    );

  const skillRun = (over: Record<string, unknown> = {}) => ({
    ...run,
    owner_kind: "skill",
    arms: 2,
    cost_usd: 0.004,
    duration_ms: 300_000,
    estimate: { cost_usd: null, duration_ms: 240_000 },
    host_agent: { id: "h", name: "Reviewer" },
    results: [ex("a", 1, { arm: "with" }), ex("a", 1, { arm: "without", pass: false, recall: 0 })],
    case_effects: [{ case_id: "a", case_name: "case-a", with: "pass", without: "fail", effect: "helped" }],
    ...over,
  });

  it("estimated vs actual with -", () => {
    view(skillRun());
    expect(screen.getByText("Estimated - \u00b7 actual $0.0040")).toBeInTheDocument();
    expect(screen.getByText("Estimated 4 min \u00b7 actual 5 min")).toBeInTheDocument();
  });

  it("effects table", () => {
    view(skillRun());
    expect(screen.getByText("Case effects")).toBeInTheDocument();
    expect(screen.getByText("Helped")).toBeInTheDocument();
    expect(screen.queryByText("Single arm")).not.toBeInTheDocument();
  });

  it("side by side arms", () => {
    view(skillRun());
    fireEvent.click(screen.getByRole("button", { name: "case-a" }));
    expect(within(screen.getByTestId("arm-with")).getByText("Pass")).toBeInTheDocument();
    expect(within(screen.getByTestId("arm-without")).getByText("Fail")).toBeInTheDocument();
  });

  it("legacy single arm", () => {
    view(skillRun({ arms: undefined, estimate: undefined, host_agent: undefined, case_effects: undefined }));
    expect(screen.getByText("Single arm")).toBeInTheDocument();
    expect(screen.queryByText("Case effects")).not.toBeInTheDocument();
  });

  it("deleted host text + skill disabled notice", () => {
    view(skillRun({ host_agent: { id: "h", name: null }, skill_disabled_at_start: true }));
    expect(screen.getByText(/Host agent was deleted/)).toBeInTheDocument();
    expect(screen.getByText("Skill disabled")).toBeInTheDocument();
  });

  it("agent run unchanged", () => {
    view({ ...run, owner_kind: "agent" });
    expect(screen.queryByText("Single arm")).not.toBeInTheDocument();
    expect(screen.queryByText(/Host agent/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Estimated/)).not.toBeInTheDocument();
  });
});
