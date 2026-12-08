import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import brief from "../../../../../../../../../../../../messages/en/brief.json";
import { RiskList } from "./RiskList";

afterEach(cleanup);

const RISKS = [
  { kind: "k", title: "Auth gap", explanation: "No check <b>x</b>", severity: "high" as const, file_refs: ["a.ts", "b.ts"] },
];

function renderList(risks = RISKS, onOpenFile = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ brief }}>
      <RiskList risks={risks} onOpenFile={onOpenFile} />
    </NextIntlClientProvider>,
  );
  return onOpenFile;
}

describe("RiskList", () => {
  it("shows a severity text label, not colour only", () => {
    renderList();
    expect(screen.getByText("High")).toBeInTheDocument();
  });

  it("expands the explanation with aria-expanded and aria-controls, as plain text", () => {
    renderList();
    const btn = screen.getByRole("button", { name: "Auth gap" });
    expect(btn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/No check/)).toBeNull();
    fireEvent.click(btn);
    expect(btn).toHaveAttribute("aria-expanded", "true");
    const panel = screen.getByText("No check <b>x</b>");
    expect(btn.getAttribute("aria-controls")).toBe(panel.id);
  });

  it("calls onOpenFile with the clicked file", () => {
    const on = renderList();
    fireEvent.click(screen.getByRole("button", { name: "Open b.ts in the diff" }));
    expect(on).toHaveBeenCalledWith("b.ts");
  });

  it("shows the empty label", () => {
    renderList([]);
    expect(screen.getByText(brief.noRisks)).toBeInTheDocument();
  });
});
