import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import masonCommon from "../../../messages/en/masonCommon.json";
import { MasonRefreshBar } from "./MasonRefreshBar";

function renderBar(props: { isFetching: boolean; dataUpdatedAt?: number; onRefresh?: () => void }) {
  const onRefresh = props.onRefresh ?? vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={{ masonCommon }}>
      <MasonRefreshBar onRefresh={onRefresh} isFetching={props.isFetching} dataUpdatedAt={props.dataUpdatedAt} />
    </NextIntlClientProvider>,
  );
  return onRefresh;
}

afterEach(cleanup);

describe("MasonRefreshBar", () => {
  it("refreshes on click and shows the update time", () => {
    const onRefresh = renderBar({ isFetching: false, dataUpdatedAt: Date.UTC(2026, 11, 20, 10, 0, 0) });
    const button = screen.getByRole("button", { name: "Refresh" });
    // idle: enabled, not busy, click calls refresh once
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute("aria-busy", "false");
    fireEvent.click(button);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    // the time text is present
    expect(screen.getByText(/^Updated /)).toBeInTheDocument();
  });

  it("is disabled and busy while fetching, with a text label", () => {
    renderBar({ isFetching: true });
    const button = screen.getByRole("button", { name: "Refresh" });
    // fetching: disabled and aria-busy, label still text
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    // before the first load there is no time
    expect(screen.getByText("Not updated yet")).toBeInTheDocument();
  });
});
