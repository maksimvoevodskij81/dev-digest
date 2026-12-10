import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../messages/en/eval.json";
import type { EvalRunSummary } from "@devdigest/shared/contracts/eval-pipeline";
import { EvalMetricCards, RegressionAlert } from "./index";
import { formatDelta, formatPct } from "./helpers";

afterEach(cleanup);

const wrap = (ui: React.ReactElement) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );

const run = {
  metrics: { recall: 0.82, precision: null, grounding_pass_rate: 0.95, cases_passed: 17, cases_total: 20 },
} as unknown as EvalRunSummary;

describe("eval-metrics", () => {
  it("null -> -, delta has sign", () => {
    wrap(<EvalMetricCards run={run} deltas={{ recall: 0.04, precision: null, grounding_pass_rate: -0.02 }} />);
    expect(screen.getByText("82%")).toBeInTheDocument();
    expect(screen.getByText("17/20")).toBeInTheDocument();
    // precision is null: value and delta both "-"
    expect(screen.getByTestId("delta-precision")).toHaveTextContent("-");
    expect(screen.getByTestId("delta-recall")).toHaveTextContent("+4.0 pts");
    expect(screen.getByTestId("delta-citation")).toHaveTextContent("-2.0 pts");
    expect(formatPct(null)).toBe("-");
    expect(formatDelta(0)).toBe("0.0 pts");
  });

  it("alert text", () => {
    wrap(<RegressionAlert alerts={[{ metric: "precision", drop: 0.02, prompt_version_label: "v7" }]} />);
    // an agent run label is shown as stored
    expect(screen.getByRole("alert")).toHaveTextContent("Precision dropped 2 pts on v7 vs the previous comparable run");
  });

  it("alert text for a skill run label has no doubled prefix", () => {
    wrap(<RegressionAlert alerts={[{ metric: "recall", drop: 0.333, prompt_version_label: "skill v1" }]} />);
    // skill runs store "skill v1"; the old template rendered "prompt vskill v1"
    expect(screen.getByRole("alert")).toHaveTextContent("Recall dropped 33.3 pts on skill v1 vs the previous comparable run");
  });
});
