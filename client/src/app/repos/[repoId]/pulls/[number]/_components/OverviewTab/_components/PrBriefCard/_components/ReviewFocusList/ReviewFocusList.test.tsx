import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import brief from "../../../../../../../../../../../../messages/en/brief.json";
import { ReviewFocusList } from "./ReviewFocusList";

afterEach(cleanup);

function renderList(items: { file: string; line: number; reason: string }[], on = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ brief }}>
      <ReviewFocusList items={items} onOpenFile={on} />
    </NextIntlClientProvider>,
  );
  return on;
}

describe("ReviewFocusList", () => {
  it("renders items in order as file:line - reason buttons", () => {
    const on = renderList([
      { file: "a.ts", line: 12, reason: "first" },
      { file: "b.ts", line: 3, reason: "second" },
    ]);
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["a.ts:12 - first", "b.ts:3 - second"]);
    fireEvent.click(buttons[1]!);
    expect(on).toHaveBeenCalledWith("b.ts", 3);
  });

  it("shows the empty label", () => {
    renderList([]);
    expect(screen.getByText(brief.focus.empty)).toBeInTheDocument();
  });
});
