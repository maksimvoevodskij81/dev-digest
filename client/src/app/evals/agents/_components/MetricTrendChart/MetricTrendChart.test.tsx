import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../messages/en/eval.json";
import { MetricTrendChart } from "./MetricTrendChart";
import { splitByDataset } from "./helpers";

function pt(i: number, ds: number) {
  return {
    run_id: `r${i}`, ran_at: `2026-05-0${i}T09:00:00Z`, model: "gpt-4.1", prompt_version_label: `v${i}`,
    dataset_version: ds, trials: 2, cost_usd: 0.23, recall: 0.8, precision: 0.9, grounding_pass_rate: 0.95,
    citation_accuracy: 0.95, pass_rate: 0.8,
  };
}
const mixed = [pt(1, 1), pt(2, 1), pt(3, 2), pt(4, 2)];

function setup(points = mixed) {
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      <MetricTrendChart points={points} />
    </NextIntlClientProvider>,
  );
}
afterEach(cleanup);

describe("splitByDataset", () => {
  it("mixed versions -> two segments", () => {
    const seg = splitByDataset([...mixed].reverse());
    expect(seg.map((g) => [g.dataset_version, g.points.length])).toEqual([[1, 2], [2, 2]]);
  });
});

describe("MetricTrendChart", () => {
  it("mixed versions -> two segments + warning", () => {
    setup();
    // 3 series x 2 segments of 2 points, no line across the boundary
    expect(screen.getAllByTestId("trend-segment")).toHaveLength(6);
    expect(screen.getAllByTestId("dataset-boundary")).toHaveLength(1);
    expect(screen.getByRole("note")).toHaveTextContent("Points use different case sets (dataset v1, v2)");
  });

  it("single dataset -> no warning, no boundary", () => {
    setup([pt(1, 1), pt(2, 1)]);
    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.queryByTestId("dataset-boundary")).toBeNull();
  });

  it("hidden table rows = points", () => {
    setup();
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows).toHaveLength(mixed.length + 1); // + header
  });

  it("focus shows tooltip", () => {
    setup();
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.focus(screen.getAllByTestId("trend-hit")[2]!);
    const tip = screen.getByRole("tooltip");
    for (const text of ["gpt-4.1", "v3", "$0.23", "80%", "90%", "95%"]) expect(tip).toHaveTextContent(text);
    fireEvent.blur(screen.getAllByTestId("trend-hit")[2]!);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});
