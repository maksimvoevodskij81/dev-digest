import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import evalMessages from "../../../../../messages/en/eval.json";
import type { EvalRunSummary, EvalWorkspaceDashboard } from "@devdigest/shared/contracts/eval-pipeline";

const h = vi.hoisted(() => ({
  dashboard: { data: undefined as unknown, isLoading: false, isError: false, refetch: () => {} },
  active: { data: [] as unknown[] },
  starts: {} as Record<string, () => Promise<unknown>>,
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../../../../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../../../lib/hooks/eval", () => ({
  useEvalDashboard: () => h.dashboard,
  useActiveEvalRuns: () => h.active,
  useStartEvalRun: (_k: string, id: string) => ({ mutateAsync: () => h.starts[id]!() }),
  evalErrorCode: (e: unknown) => (e as { code?: string }).code,
}));

import { EvalDashboardView } from "./index";

const metrics = { recall: 0.8, precision: 0.9, grounding_pass_rate: 1, cases_passed: 3, cases_total: 4 };
const run = (over: Partial<EvalRunSummary>): EvalRunSummary =>
  ({
    id: "r1",
    owner_kind: "agent",
    owner_id: "a1",
    owner_name: "Security",
    status: "done",
    prompt_version_label: "v3",
    started_at: "2026-05-29T09:14:00Z",
    metrics,
    ...over,
  }) as EvalRunSummary;
const agent = (id: string, name: string, cases_active: number, last_full: EvalRunSummary | null) => ({
  agent_id: id, name, model: "gpt-4.1", enabled: true, cases_active, last_full, recall_trend: [0.5, 0.8],
});

const renderIt = () =>
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: evalMessages }}>
      <EvalDashboardView />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  h.active.data = [];
  h.starts = {};
});
afterEach(cleanup);

describe("EvalDashboardView", () => {
  it("never run agent and a running run with status text", () => {
    const dash: EvalWorkspaceDashboard = {
      cases_total: 5,
      agents: [agent("a1", "Security", 3, run({})), agent("a2", "Perf", 2, null)] as never,
      recent_runs: [run({ id: "r2", status: "running", owner_name: "Perf", owner_id: "a2" })],
    };
    h.dashboard.data = dash;
    renderIt();
    // an agent without a full run shows "never run"
    expect(screen.getByText("never run")).toBeInTheDocument();
    // a running run is listed with its status, not hidden
    expect(screen.getAllByText("Running").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("3/4").length).toBeGreaterThanOrEqual(1);
  });

  it("run all reports skips by code", async () => {
    h.dashboard.data = {
      cases_total: 9,
      agents: [
        agent("a1", "Alpha", 3, null),
        agent("a2", "Beta", 0, null),
        agent("a3", "Gamma", 2, null),
        agent("a4", "Delta", 2, null),
        agent("a5", "Eps", 2, null),
      ],
      recent_runs: [],
    };
    const ok = vi.fn().mockResolvedValue({});
    h.starts = {
      a1: ok,
      a3: () => Promise.reject(Object.assign(new Error("x"), { code: "missing_api_key" })),
      a4: () => Promise.reject(Object.assign(new Error("x"), { code: "run_active" })),
      a5: () => Promise.reject(Object.assign(new Error("boom"), { code: "weird" })),
    };
    renderIt();
    fireEvent.click(screen.getByRole("button", { name: "Run all agents" }));
    expect(await screen.findByText("Beta: Skipped: no active cases")).toBeInTheDocument();
    await waitFor(() => expect(ok).toHaveBeenCalledTimes(1));
    expect(screen.getByText("Gamma: Skipped: API key is missing")).toBeInTheDocument();
    expect(screen.getByText("Delta: Skipped: a run is already active")).toBeInTheDocument();
    expect(screen.getByText("Eps: boom")).toBeInTheDocument();
    expect(screen.queryByText(/Alpha:/)).not.toBeInTheDocument();
  });

  it("empty state when the workspace has no cases", () => {
    h.dashboard.data = { cases_total: 0, agents: [], recent_runs: [] };
    renderIt();
    expect(screen.getByText("No agents with eval cases yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run all agents" })).toBeDisabled();
  });
});
