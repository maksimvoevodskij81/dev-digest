import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { BlastRadiusResponse } from "@devdigest/shared/contracts/blast.js";
import blast from "../../../../../../../../../../messages/en/blast.json";

const mutate = vi.fn();
const state = {
  blast: { data: undefined, isLoading: false, isError: false } as {
    data: BlastRadiusResponse | undefined;
    isLoading: boolean;
    isError: boolean;
  },
  resync: { isPending: false, isSuccess: false, isError: false },
};
vi.mock("../../../../../../../../../lib/hooks/blast", async (orig) => ({
  ...(await orig<typeof import("../../../../../../../../../lib/hooks/blast")>()),
  useBlastRadius: () => state.blast,
  useResyncBlast: () => ({ mutate, ...state.resync }),
}));

import { BlastCard } from "./BlastCard";

const DATA: BlastRadiusResponse = {
  changed_symbols: [{ name: "rowsToSettings", file: "src/s.ts", kind: "function" }],
  downstream: [
    {
      symbol: "rowsToSettings",
      callers: [
        { name: "load", file: "src/a.ts", line: 12 },
        { name: "save", file: "src/b.ts", line: 7 },
      ],
      endpoints_affected: ["GET /settings"],
      crons_affected: ["nightly-sync"],
    },
  ],
  summary: "",
  stats: { symbols: 1, callers: 2, endpoints: 1, crons: 1 },
  degraded: false,
  reason: null,
  repo_id: "r1",
  repo_full_name: "o/r",
  commit_sha: "abc123",
  max_callers_per_symbol: 20,
};

afterEach(() => {
  cleanup();
  mutate.mockReset();
  state.blast = { data: undefined, isLoading: false, isError: false };
  state.resync = { isPending: false, isSuccess: false, isError: false };
});

function renderCard() {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ blast }}>
        <BlastCard prId="p1" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("BlastCard", () => {
  it("renders the summary counts", () => {
    state.blast = { data: { ...DATA, stats: { symbols: 3, callers: 5, endpoints: 2, crons: 4 } }, isLoading: false, isError: false };
    renderCard();
    const expected: [string, string][] = [["3", "symbols"], ["5", "callers"], ["2", "endpoints"], ["4", "cron/jobs"]];
    for (const [value, label] of expected) {
      expect(screen.getByText(label).previousSibling).toHaveTextContent(value);
    }
  });

  it("renders callers as file:line links to the GitHub line at commit_sha", () => {
    state.blast = { data: DATA, isLoading: false, isError: false };
    renderCard();
    const link = screen.getByRole("link", { name: "Open src/a.ts line 12 on GitHub" });
    expect(link).toHaveTextContent("src/a.ts:12");
    expect(link).toHaveAttribute("href", "https://github.com/o/r/blob/abc123/src/a.ts#L12");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
    expect(screen.getByText("2 callers")).toBeInTheDocument();
  });

  it("folds the callers from tests, so the product code is seen first", () => {
    const callers = [
      { name: "opens", file: "src/Shop.Api/Controllers/CartController.cs", line: 3 },
      { name: "Opens_Ok", file: "src/Shop.UnitTests/CartControllerTests.cs", line: 9 },
    ];
    state.blast = { data: { ...DATA, downstream: [{ ...DATA.downstream[0]!, callers }] }, isLoading: false, isError: false };
    renderCard();
    // expected: the test caller is inside a closed fold, the product one is not
    const fold = screen.getByText("In tests (1)").closest("details") as HTMLDetailsElement;
    expect(fold.open).toBe(false);
    expect(fold).toHaveTextContent("Opens_Ok");
    expect(fold).not.toHaveTextContent("CartController.cs:3");
    // expected: the short label keeps the full path in the tooltip
    expect(screen.getByText("Controllers/CartController.cs:3")).toHaveAttribute("title", "src/Shop.Api/Controllers/CartController.cs:3");
  });

  it("renders endpoints and crons in separate rows", () => {
    state.blast = { data: DATA, isLoading: false, isError: false };
    renderCard();
    const ep = screen.getByText("GET /settings").parentElement as HTMLElement;
    const cron = screen.getByText("nightly-sync").parentElement as HTMLElement;
    expect(ep).not.toBe(cron);
    expect(ep).toHaveTextContent("Endpoints");
    expect(cron).toHaveTextContent("Cron jobs");
  });

  it("shows noDownstream when there are no callers", () => {
    state.blast = {
      data: { ...DATA, downstream: [], stats: { symbols: 2, callers: 0, endpoints: 0, crons: 0 } },
      isLoading: false,
      isError: false,
    };
    renderCard();
    expect(screen.getByText("2 changed symbol(s), no downstream callers found.")).toBeInTheDocument();
  });

  it("shows the incomplete-index note with the reason and a Resync button that calls mutate", () => {
    state.blast = { data: { ...DATA, degraded: true, reason: "index_partial" }, isLoading: false, isError: false };
    renderCard();
    const note = screen.getByRole("status");
    expect(note).toHaveTextContent("Index incomplete");
    expect(note).toHaveTextContent("covers only part of the repository");
    fireEvent.click(screen.getByRole("button", { name: "Resync" }));
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it("shows resync progress and result messages", () => {
    state.blast = { data: { ...DATA, degraded: true, reason: "no_data" }, isLoading: false, isError: false };
    state.resync = { isPending: false, isSuccess: true, isError: false };
    renderCard();
    expect(screen.getByRole("status")).toHaveTextContent("Resync started");
  });

  it("does not show the note when not degraded", () => {
    state.blast = { data: DATA, isLoading: false, isError: false };
    renderCard();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resync" })).not.toBeInTheDocument();
  });

  it("shows the limit from max_callers_per_symbol", () => {
    state.blast = { data: { ...DATA, max_callers_per_symbol: 7 }, isLoading: false, isError: false };
    renderCard();
    expect(screen.getByText("Up to 7 callers per symbol")).toBeInTheDocument();
  });

  it("shows a busy skeleton while loading", () => {
    state.blast = { data: undefined, isLoading: true, isError: false };
    renderCard();
    expect(screen.getByLabelText("Loading blast radius…")).toHaveAttribute("aria-busy", "true");
  });

  it("shows an error alert, and keeps stale data with a stale error", () => {
    state.blast = { data: undefined, isLoading: false, isError: true };
    renderCard();
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load the blast radius.");
    cleanup();
    state.blast = { data: DATA, isLoading: false, isError: true };
    renderCard();
    expect(screen.getByRole("alert")).toHaveTextContent("Showing the last loaded one");
    expect(screen.getByText("rowsToSettings")).toBeInTheDocument();
  });
});
