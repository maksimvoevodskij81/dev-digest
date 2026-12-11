import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../messages/en/eval.json";
import type { EvalRunSummary } from "@devdigest/shared/contracts/eval-pipeline";
import { EvalRunHistory } from "./index";

afterEach(cleanup);

const mk = (id: string, day: number, over: Partial<EvalRunSummary> = {}): EvalRunSummary =>
  ({
    id,
    scope: "full",
    status: "done",
    dataset_version: 1,
    prompt_version_label: `v${day}`,
    model: "gpt-4.1",
    started_at: `2026-05-${String(day).padStart(2, "0")}T09:14:00Z`,
    cost_usd: 0.23,
    metrics: { recall: 0.82, precision: 0.91, grounding_pass_rate: 0.95, cases_passed: 17, cases_total: 20 },
    ...over,
  }) as EvalRunSummary;

const runs = [mk("c", 29, { scope: "subset", cost_usd: null, metrics: { recall: null, precision: null, grounding_pass_rate: null, cases_passed: 1, cases_total: 1 } as EvalRunSummary["metrics"] }), mk("b", 27), mk("a", 25)];

const renderIt = (onCompare = vi.fn()) => {
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      <EvalRunHistory runs={runs} onCompare={onCompare} />
    </NextIntlClientProvider>,
  );
  return onCompare;
};

describe("EvalRunHistory", () => {
  it("Compare only at exactly 2; third selection blocked; null -> -", () => {
    const onCompare = renderIt();
    const compare = screen.getByRole("button", { name: "Compare" });
    const boxes = screen.getAllByRole("checkbox");
    expect(compare).toBeDisabled();
    expect(screen.getByText("Subset")).toBeInTheDocument();
    expect(screen.getAllByText("-").length).toBeGreaterThanOrEqual(4); // null metrics + cost

    fireEvent.click(boxes[0]!);
    expect(compare).toBeDisabled();
    fireEvent.click(boxes[1]!);
    expect(compare).toBeEnabled();
    // third selection blocked
    expect(boxes[2]).toBeDisabled();
    fireEvent.click(boxes[2]!);
    expect(boxes[2]).not.toBeChecked();

    fireEvent.click(compare);
    // base = older run (b, 27th), head = newer (c, 29th)
    expect(onCompare).toHaveBeenCalledWith("b", "c");

    fireEvent.click(boxes[0]!);
    expect(compare).toBeDisabled();
  });

  it("legacy single arm", () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        <EvalRunHistory
          runs={[mk("s", 20, { owner_kind: "skill" }), mk("p", 19, { owner_kind: "skill", arms: 2 }), mk("g", 18, { owner_kind: "agent" })]}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getAllByText("Single arm")).toHaveLength(1);
  });
});
