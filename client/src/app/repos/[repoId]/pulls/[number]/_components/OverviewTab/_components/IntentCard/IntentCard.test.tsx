import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrIntentRecord } from "@devdigest/shared";
import intent from "../../../../../../../../../../messages/en/intent.json";

const mutate = vi.fn();
const state = {
  intent: { data: undefined, isLoading: false, isError: false } as {
    data: PrIntentRecord | undefined;
    isLoading: boolean;
    isError: boolean;
  },
  recompute: { isPending: false, isError: false } as { isPending: boolean; isError?: boolean },
};
vi.mock("../../../../../../../../../lib/hooks/intent", () => ({
  useIntent: () => state.intent,
  useRecomputeIntent: () => ({
    mutate,
    isPending: state.recompute.isPending,
    isError: state.recompute.isError ?? false,
  }),
}));

import { IntentCard } from "./IntentCard";

const DATA: PrIntentRecord = {
  pr_id: "p1",
  intent: "Add rate limiting to login",
  in_scope: ["Limiter middleware", "Config flag"],
  out_of_scope: ["Admin UI"],
};

afterEach(() => {
  cleanup();
  mutate.mockReset();
  state.intent = { data: undefined, isLoading: false, isError: false };
  state.recompute = { isPending: false, isError: false };
});

function renderCard() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ intent }}>
      <IntentCard prId="p1" />
    </NextIntlClientProvider>,
  );
}

describe("IntentCard", () => {
  it("renders summary and every in/out item, and Recompute triggers the mutation", () => {
    state.intent = { data: DATA, isLoading: false, isError: false };
    renderCard();
    // protects that the summary is shown
    expect(screen.getByText("Add rate limiting to login")).toBeInTheDocument();
    // protects that every scope item is listed
    for (const it of ["Limiter middleware", "Config flag", "Admin UI"]) {
      expect(screen.getByText(it)).toBeInTheDocument();
    }
    expect(screen.getByText("In scope")).toBeInTheDocument();
    expect(screen.getByText("Out of scope")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Recompute" }));
    // protects that the button starts a recompute
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it("shows the empty-list text for an empty scope list", () => {
    state.intent = { data: { ...DATA, out_of_scope: [] }, isLoading: false, isError: false };
    renderCard();
    // protects the empty-state text instead of a blank list
    expect(screen.getAllByText("Nothing listed")).toHaveLength(1);
  });

  it("shows a busy skeleton while loading, without summary or error", () => {
    state.intent = { data: undefined, isLoading: true, isError: false };
    renderCard();
    // protects the loading skeleton
    expect(screen.getByLabelText("Computing intent…")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("disables the button and shows Recomputing while the mutation is pending", () => {
    state.intent = { data: DATA, isLoading: false, isError: false };
    state.recompute = { isPending: true };
    renderCard();
    const btn = screen.getByRole("button", { name: "Recomputing…" });
    // protects against double-submit during recompute
    expect(btn).toBeDisabled();
    // cached summary stays visible while recomputing
    expect(screen.getByText("Add rate limiting to login")).toBeInTheDocument();
  });

  it("shows the error text with a working Recompute button when loading failed", () => {
    state.intent = { data: undefined, isLoading: false, isError: true };
    renderCard();
    // protects the error state
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load the PR intent.");
    fireEvent.click(screen.getByRole("button", { name: "Recompute" }));
    // protects the retry path from the error state
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it("surfaces an error when the query errored but cached data exists", () => {
    state.intent = { data: DATA, isLoading: false, isError: true };
    renderCard();
    // protects that a failure is not swallowed when stale data is shown
    expect(screen.getByRole("alert")).toHaveTextContent("Showing the last saved one");
    expect(screen.getByText(DATA.intent)).toBeInTheDocument();
  });

  it("surfaces a failed recompute while keeping the cached intent", () => {
    state.intent = { data: DATA, isLoading: false, isError: false };
    state.recompute = { isPending: false, isError: true };
    renderCard();
    // protects that a failed Recompute is visible, not silently ignored
    expect(screen.getByRole("alert")).toHaveTextContent("Could not refresh the intent");
    expect(screen.getByText(DATA.intent)).toBeInTheDocument();
  });
});
