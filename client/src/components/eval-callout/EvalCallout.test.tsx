import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { EvalCallout as EvalCalloutData } from "@devdigest/shared/contracts/eval-pipeline.js";
import messages from "../../../messages/en/eval.json";
import { EvalCallout } from "./EvalCallout";

function make(over: Partial<EvalCalloutData> = {}): EvalCalloutData {
  return {
    base_run_id: "r3",
    head_run_id: "r4",
    kind: "moved",
    metric: "recall",
    direction: "down",
    delta: -0.125,
    base_value: 0.8,
    head_value: 0.675,
    base_label: "v3",
    head_label: "v4",
    config_changes: [],
    dataset: { base: 10, head: 10 },
    regressed: [],
    fixed: [],
    errored: [],
    more: { regressed: 0, fixed: 0, errored: 0 },
    ...over,
  };
}

function setup(callout: EvalCalloutData | null, onOpenCompare = vi.fn()) {
  const view = render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      <EvalCallout callout={callout} onOpenCompare={onOpenCompare} />
    </NextIntlClientProvider>,
  );
  return { onOpenCompare, ...view };
}

afterEach(cleanup);

describe("EvalCallout", () => {
  it("down 12.5 pt, v3 -> v4", () => {
    setup(make());
    const text = screen.getByRole("status").textContent ?? "";
    expect(text).toContain("Recall went down by 12.5 points");
    expect(text).toContain("v3");
    expect(text).toContain("v4");
  });

  it("flat", () => {
    setup(make({ kind: "flat", metric: null, direction: null, delta: 0 }));
    expect(screen.getByText("No change since the previous comparable run")).toBeTruthy();
  });

  it("dataset changed + Open compare", () => {
    setup(make({ kind: "dataset_changed", dataset: { base: 8, head: 10 } }));
    expect(screen.getByText(/8 cases to 10 cases/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open compare" })).toBeTruthy();
  });

  it("+2 more", () => {
    setup(make({ regressed: [{ case_id: "c1", case_name: "a" }], more: { regressed: 2, fixed: 0, errored: 0 } }));
    expect(screen.getByText("+2 more")).toBeTruthy();
    expect(screen.getByText("a")).toBeTruthy();
  });

  it("<b> literal", () => {
    const { container } = setup(make({ fixed: [{ case_id: "c1", case_name: "<b>x</b>" }] }));
    expect(screen.getByText("<b>x</b>")).toBeTruthy();
    expect(container.querySelector("b")).toBeNull();
  });

  it("Open compare passes base/head", () => {
    const { onOpenCompare } = setup(make());
    fireEvent.click(screen.getByRole("button", { name: "Open compare" }));
    expect(onOpenCompare).toHaveBeenCalledWith("r3", "r4");
  });

  it("no Open compare without a base run; null renders nothing", () => {
    setup(make({ base_run_id: null }));
    expect(screen.queryByRole("button", { name: "Open compare" })).toBeNull();
    cleanup();
    const { container } = setup(null);
    expect(container.innerHTML).toBe("");
  });

  it("polite live region", () => {
    setup(make());
    expect(screen.getByRole("status").getAttribute("aria-live")).toBe("polite");
  });
});
