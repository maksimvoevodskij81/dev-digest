import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AgentPerf, AgentPerfRow } from "@devdigest/shared";
import messages from "../../../../../messages/en/agentPerformance.json";

const h = vi.hoisted(() => ({ q: {} as Record<string, unknown>, qs: "" }));

vi.mock("../../../../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(h.qs),
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => "/agent-performance",
}));
vi.mock("../../../../lib/hooks/agent-performance", () => ({ useAgentPerformance: () => h.q }));

import { AgentPerformanceView } from "./AgentPerformanceView";

const row = (name: string, over: Partial<AgentPerfRow> = {}): AgentPerfRow => ({
  agent_id: `id-${name}`, agent_name: name, provider: "openai", model: "gpt-x", runs: 4, findings_total: 6, accepted: 3,
  dismissed: 1, accept_rate: 0.75, dismiss_rate: 0.25, avg_findings_per_run: 1.5, total_cost_usd: 0.04, avg_cost_usd: 0.02,
  avg_latency_ms: 65_000, last_run_at: "2026-12-24T10:00:00.000Z", findings_by_severity: { CRITICAL: 1, WARNING: 2, SUGGESTION: 3 },
  trend: [], unsuccessful_runs: 1, priced_runs: 2, decided: 4, ...over,
});
const NO_RUNS = row("Idle", { runs: 0, findings_total: 0, accepted: 0, dismissed: 0, accept_rate: null, avg_cost_usd: null, total_cost_usd: null, avg_latency_ms: null, last_run_at: null, priced_runs: 0, decided: 0 });
const DATA: AgentPerf = {
  summary: { runs: 4, total_cost_usd: 0.04, avg_accept_rate: 0.75, most_active_agent: "Sec", most_active_runs: 4, priced_runs: 2, accepted: 3, decided: 4 },
  period: { from: "a", to: "b" },
  agents: [row("Sec"), NO_RUNS],
  cost_by_agent: [{ label: "Sec", value: 0.04 }],
  cost_by_model: [{ label: "gpt-x", value: 0.03 }, { label: "gpt-y", value: 0.01 }],
};

function setup() {
  render(
    <NextIntlClientProvider locale="en" messages={{ agentPerformance: messages }}>
      <AgentPerformanceView />
    </NextIntlClientProvider>,
  );
}
beforeEach(() => { h.qs = ""; h.q = { data: DATA, isError: false, refetch: vi.fn() }; });
afterEach(cleanup);

describe("AgentPerformanceView", () => {
  it("shows a skeleton while loading, no numbers", () => {
    h.q = { data: undefined, isError: false };
    setup();
    expect(screen.getByLabelText("Loading agent performance…")).toBeInTheDocument();
    expect(screen.queryByText("Total runs")).toBeNull();
  });

  it("on error shows Retry and no numbers, even if old data is cached", () => {
    const refetch = vi.fn();
    h.q = { data: DATA, isError: true, refetch };
    setup();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(refetch).toHaveBeenCalled();
    expect(screen.queryByText("Total runs")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("says the range is wrong for an invalid custom period", () => {
    h.qs = "period=custom&from=2026-12-05&to=2026-12-01";
    h.q = { data: undefined, isError: false, fetchStatus: "idle" };
    setup();
    expect(screen.getByRole("alert")).toHaveTextContent("The date range is wrong");
  });

  it("shows one empty state when no agent has runs", () => {
    h.q = { data: { ...DATA, summary: { ...DATA.summary, runs: 0 }, agents: [NO_RUNS] }, isError: false };
    setup();
    expect(screen.getByText("No agent runs in this period")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows tiles with denominators, the cost note and rows without zeros", () => {
    setup();
    expect(screen.getByText("2 of 4 runs priced")).toBeInTheDocument();
    expect(screen.getByText("3 of 4 decided accepted")).toBeInTheDocument();
    expect(screen.getByText("4 runs")).toBeInTheDocument();
    expect(screen.getByText(/estimate by DevDigest.*not matched with provider billing/)).toBeInTheDocument();
    expect(screen.getByText("2 of 4 priced")).toBeInTheDocument();
    const idle = screen.getByText("Idle").closest("tr")!;
    expect(within(idle).getByText("No runs in this period")).toBeInTheDocument();
    expect(idle.textContent).not.toMatch(/\$|0%|\b0\b/);
    // cost splits: bars with $ and %, plus a total line
    const model = screen.getByRole("region", { name: "Cost by model" });
    expect(within(model).getByText("$0.030 · 75%")).toBeInTheDocument();
    expect(within(model).getByText("$0.040")).toBeInTheDocument();
  });

  it("links View to the Stats tab with the same period", () => {
    h.qs = "period=custom&from=2026-12-01&to=2026-12-03";
    setup();
    const href = screen.getByRole("link", { name: "View Sec" }).getAttribute("href")!;
    const url = new URL(href, "http://x");
    expect(url.pathname).toBe("/agents/id-Sec");
    expect(Object.fromEntries(url.searchParams)).toEqual({ tab: "stats", period: "custom", from: "2026-12-01", to: "2026-12-03" });
  });

  it("expands a row and sorts through buttons with aria-sort", () => {
    h.q = { data: { ...DATA, agents: [row("A", { runs: 1 }), row("B", { runs: 9 })] }, isError: false };
    setup();
    const names = () => screen.getAllByRole("button", { name: /Show details of/ }).map((b) => b.textContent);
    expect(names()).toEqual(["▸ B", "▸ A"]);
    const runsTh = screen.getByRole("columnheader", { name: /Runs/ });
    expect(runsTh).toHaveAttribute("aria-sort", "descending");
    fireEvent.click(within(runsTh).getByRole("button"));
    expect(runsTh).toHaveAttribute("aria-sort", "ascending");
    expect(names()).toEqual(["▸ A", "▸ B"]);

    const open = screen.getByRole("button", { name: "Show details of A" });
    fireEvent.click(open);
    expect(open).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Unsuccessful runs (failed or cancelled)")).toBeInTheDocument();
  });

  it("marks a small sample", () => {
    h.q = { data: { ...DATA, agents: [row("A", { decided: 2, accepted: 1, dismissed: 1, accept_rate: 0.5 })] }, isError: false };
    setup();
    expect(screen.getByText("Small sample")).toBeInTheDocument();
    expect(screen.getByText("1 of 2 decided")).toBeInTheDocument();
  });
});
