import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import messages from "../../../../../../../messages/en/multiAgent.json";

const mocks = vi.hoisted(() => ({
  run: undefined as unknown,
  invalidate: vi.fn(),
}));
vi.mock("@/lib/hooks/multi-agent", () => ({
  useMultiRun: () => ({ data: mocks.run, isError: false }),
  useMultiRunFindings: () => ({ data: { findings: [], groups: [] }, isError: false }),
}));
vi.mock("@/lib/hooks", () => ({ usePullDetail: () => ({ data: { number: 7, title: "Fix it" } }) }));
vi.mock("./_components/AgentColumns", () => ({ AgentColumns: () => <div>COLUMNS</div> }));
vi.mock("./_components/AgentTabs", () => ({ AgentTabs: () => <div>TABS</div> }));
vi.mock("./_components/DisagreeBlock", () => ({ DisagreeBlock: () => null }));

import { MultiRunResults } from "./MultiRunResults";

const mk = (statuses: (string | null)[]) => ({
  id: "m1",
  pr_id: "p1",
  ran_at: "2026-12-17T10:00:00Z",
  status: "running",
  runs: statuses.map((status, i) => ({ run_id: `r${i}`, agent_id: i === 1 ? null : `a${i}`, status })),
});
const qc = new QueryClient();
qc.invalidateQueries = mocks.invalidate;
const ui = () => (
  <QueryClientProvider client={qc}>
    <NextIntlClientProvider locale="en" messages={{ multiAgent: messages }}>
      <MultiRunResults repoId="r1" multiRunId="m1" />
    </NextIntlClientProvider>
  </QueryClientProvider>
);

// This jsdom/node combo has no usable localStorage: use a small in-memory one.
const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
});

afterEach(() => {
  cleanup();
  store.clear();
  vi.clearAllMocks();
});

describe("MultiRunResults", () => {
  it("switches mode, marks it with aria-pressed and remembers it after remount", async () => {
    mocks.run = mk(["running", "running"]);
    const { unmount } = render(ui());
    expect(screen.getByText("COLUMNS")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tabs + detail" }));
    expect(screen.getByText("TABS")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tabs + detail" }).getAttribute("aria-pressed")).toBe("true");
    unmount();
    render(ui());
    await waitFor(() => expect(screen.getByText("TABS")).toBeTruthy());
  });

  it("links Start new review with the PR and the non-null agent ids", () => {
    mocks.run = mk(["running", "running", "done"]);
    render(ui());
    const href = screen.getByRole("link", { name: "Start new review" }).getAttribute("href");
    expect(href).toBe("/repos/r1/multi-agent?pr=p1&agents=a0%2Ca2&new=1");
  });

  it("invalidates the findings key when a run becomes terminal, not on mount", () => {
    mocks.run = mk(["running", "running"]);
    const { rerender } = render(ui());
    expect(mocks.invalidate).not.toHaveBeenCalled();
    mocks.run = mk(["done", "running"]);
    rerender(ui());
    expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ["reviews", "p1"] });
  });
});
