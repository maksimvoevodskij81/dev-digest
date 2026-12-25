import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent, AgentPerf, AgentPerfRow } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/agentPerformance.json";

const h = vi.hoisted(() => ({ q: {} as Record<string, unknown>, args: undefined as unknown }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("tab=stats"),
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => "/agents/ag1",
}));
vi.mock("../../../../../../../lib/hooks/agent-performance", () => ({
  useAgentPerformance: (a: unknown) => ((h.args = a), h.q),
}));

import { StatsTab } from "./StatsTab";

const AGENT = { id: "ag1", name: "Sec" } as Agent;
const ROW: AgentPerfRow = {
  agent_id: "ag1", agent_name: "Sec", provider: "openai", model: "gpt-x", runs: 4, findings_total: 6, accepted: 3, dismissed: 1,
  accept_rate: 0.75, dismiss_rate: 0.25, avg_findings_per_run: 1.5, total_cost_usd: 0.04, avg_cost_usd: 0.02, avg_latency_ms: 65_000,
  last_run_at: "2026-12-24T10:00:00.000Z", findings_by_severity: { CRITICAL: 1, WARNING: 2, SUGGESTION: 3 }, trend: [0, 2, 4],
  unsuccessful_runs: 1, priced_runs: 2, decided: 4,
};
const data = (agents: AgentPerfRow[]): AgentPerf => ({
  summary: { runs: 4, total_cost_usd: 0.04, avg_accept_rate: 0.75, most_active_agent: "Sec", most_active_runs: 4, priced_runs: 2, accepted: 3, decided: 4 },
  period: { from: "a", to: "b" }, agents, cost_by_agent: [], cost_by_model: [{ label: "gpt-x", value: 0.04 }],
});

function setup() {
  render(
    <NextIntlClientProvider locale="en" messages={{ agentPerformance: messages }}>
      <StatsTab agent={AGENT} />
    </NextIntlClientProvider>,
  );
}
afterEach(cleanup);

describe("StatsTab", () => {
  it("asks for this agent and shows the same formatted numbers as the dashboard", () => {
    h.q = { data: data([ROW]), isError: false };
    setup();
    expect(h.args).toMatchObject({ period: "30d", agentId: "ag1" });
    expect(screen.getByText("75%")).toBeInTheDocument();
    expect(screen.getByText("3 of 4 decided")).toBeInTheDocument();
    expect(screen.getByText("2 of 4 priced")).toBeInTheDocument();
    // findings per run and the trend are readable without the picture
    expect(screen.getByText("1.5 per run")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /0, 2, 4/ })).toBeInTheDocument();
    expect(screen.getByText("1m 05s")).toBeInTheDocument();
    expect(screen.getByText(/not matched with provider billing/)).toBeInTheDocument();
  });

  it("says there are no runs instead of showing zeros", () => {
    h.q = { data: data([{ ...ROW, runs: 0 }]), isError: false };
    setup();
    expect(screen.getByText("This agent has no runs in this period.")).toBeInTheDocument();
  });

  it("shows a skeleton while loading", () => {
    h.q = { data: undefined, isError: false };
    setup();
    expect(screen.getByLabelText("Loading agent performance…")).toBeInTheDocument();
  });
});
