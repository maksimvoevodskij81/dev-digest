import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import evalMessages from "../../../../../messages/en/eval.json";
import type { EvalRunSummary, EvalWorkspaceDashboard } from "@devdigest/shared/contracts/eval-pipeline";

const h = vi.hoisted(() => ({
  dashboard: { data: undefined as unknown, isLoading: false, isError: false, refetch: () => {} },
  active: { data: [] as unknown[] },
  plan: { data: undefined as unknown, isError: false, refetch: () => {} },
  batch: { data: null as unknown },
  confirm: {
    mutate: vi.fn() as (v: undefined, o: { onSuccess: (r: unknown) => void }) => void,
    isPending: false,
    isError: false,
    error: undefined as unknown,
  },
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../../../../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../../../components/eval-run-detail", () => ({
  EvalRunDetail: ({ runId, onClose }: { runId: string; onClose: () => void }) => (
    <div data-testid="run-detail" onClick={onClose}>{runId}</div>
  ),
}));
vi.mock("../../../../lib/hooks/eval", () => ({
  useEvalDashboard: () => h.dashboard,
  useActiveEvalRuns: () => h.active,
  useRunAllPlan: () => h.plan,
  useConfirmRunAll: () => h.confirm,
  useCurrentEvalBatch: () => h.batch,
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
    cost_usd: 0.0123,
    ...over,
  }) as EvalRunSummary;
const agent = (id: string, name: string, cases_active: number, last_full: EvalRunSummary | null) => ({
  agent_id: id, name, model: "gpt-4.1", enabled: true, cases_active, last_full, recall_trend: [0.5, 0.8],
});
const estimate = (executions: number, source: "model" | "none" = "model") => ({ executions, cost_usd: source === "none" ? null : 0.5, basis: { source, runs_used: 1 } });
const planRow = (over: Record<string, unknown>) => ({
  owner_kind: "agent", owner_id: "a1", owner_name: "Alpha", host_agent: null, action: "start", reason: null,
  active_run_id: null, estimate: estimate(4), ...over,
});
const totals = (over: Record<string, unknown> = {}) => ({
  owners_to_start: 1, executions: 4, cost_usd: 0.5, cost_complete: true, owners_without_history: 0, duration_ms: 90_000, ...over,
});
const setPlan = (rows: unknown[], t: Record<string, unknown> = {}, max = 500) => {
  h.plan.data = { rows, totals: totals(t), max_executions: max, active_batch_id: null };
};
const item = (over: Record<string, unknown>) => ({
  owner_kind: "agent", owner_id: "a1", owner_name: "Alpha", host_agent: null, outcome: "queued", reason: null,
  message: null, run_id: "r1", executions: 4, estimate: null, ...over,
});
const batch = (over: Record<string, unknown>) => ({
  batch_id: "b1", status: "active", active: true, started_at: "2026-05-29T09:14:00Z", finished_at: null,
  max_executions: 500, total_executions: 4, items: [item({})], runs: [run({ status: "running" })], ...over,
});

const ui = () => (
  <NextIntlClientProvider locale="en" messages={{ eval: evalMessages }}>
    <EvalDashboardView />
  </NextIntlClientProvider>
);
const renderIt = () => render(ui());
const openModal = () => fireEvent.click(screen.getByRole("button", { name: "Run all evals" }));
const baseDash = () => {
  h.dashboard.data = { cases_total: 5, agents: [agent("a1", "Alpha", 3, null)], recent_runs: [] } as unknown;
};

beforeEach(() => {
  h.active.data = [];
  h.plan.data = undefined;
  h.plan.isError = false;
  h.batch.data = null;
  h.confirm.mutate = vi.fn();
  h.confirm.isPending = false;
  h.confirm.isError = false;
  h.confirm.error = undefined;
  baseDash();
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

  it("empty state when the workspace has no cases", () => {
    h.dashboard.data = { cases_total: 0, agents: [], recent_runs: [] };
    renderIt();
    expect(screen.getByText("No agents with eval cases yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run all evals" })).toBeDisabled();
  });

  it("plan rows + skip reasons", () => {
    setPlan(
      [
        planRow({}),
        planRow({ owner_kind: "skill", owner_id: "s1", owner_name: "Sk", action: "skip", reason: "no_host_agent", estimate: null }),
        planRow({ owner_id: "a3", owner_name: "Gamma", action: "skip", reason: "missing_api_key", estimate: null }),
      ],
    );
    renderIt();
    openModal();
    const dlg = within(screen.getByRole("dialog"));
    // a start row and the skip reasons are listed per owner
    expect(dlg.getByText("Alpha")).toBeInTheDocument();
    expect(dlg.getByText(/The API key is missing/)).toBeInTheDocument();
    expect(dlg.getByText(/No agent is linked to this skill/)).toBeInTheDocument();
    expect(dlg.getByText("1 item")).toBeInTheDocument();
    expect(dlg.getByText("4 executions")).toBeInTheDocument();
  });

  it("run_active opens the run detail of active_run_id", () => {
    setPlan([planRow({ action: "skip", reason: "run_active", active_run_id: "run-77", estimate: null })], { owners_to_start: 0, executions: 0 });
    renderIt();
    openModal();
    fireEvent.click(screen.getByRole("button", { name: "Open active run" }));
    // the shared run detail gets the id of the active run
    expect(screen.getByTestId("run-detail")).toHaveTextContent("run-77");
  });

  it("at least $X", () => {
    setPlan([planRow({}), planRow({ owner_id: "a2", owner_name: "Beta", estimate: estimate(2, "none") })], {
      owners_to_start: 2, cost_complete: false, owners_without_history: 1, cost_usd: 0.5,
    });
    renderIt();
    openModal();
    // a partial total is shown as a lower bound, and the owner without history is marked
    expect(screen.getByText("At least $0.50 (1 item has no history)")).toBeInTheDocument();
    expect(screen.getByText("No history")).toBeInTheDocument();
  });

  it("exact total shows About $X", () => {
    setPlan([planRow({})]);
    renderIt();
    openModal();
    expect(screen.getByText("About $0.50")).toBeInTheDocument();
  });

  it("over 500 -> Confirm disabled", () => {
    setPlan([planRow({ estimate: estimate(600) })], { executions: 600 });
    renderIt();
    openModal();
    // over the limit: message shown and no start possible
    expect(screen.getByText("600 executions is over the limit of 500")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm and start" })).toBeDisabled();
  });

  it("0 eligible -> Nothing to run", () => {
    setPlan([planRow({ action: "skip", reason: "no_active_cases", estimate: null })], { owners_to_start: 0, executions: 0 });
    renderIt();
    openModal();
    expect(screen.getByText("Nothing to run")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm and start" })).toBeDisabled();
  });

  it("confirm -> queued/skipped rows + panel", () => {
    setPlan([planRow({})]);
    h.confirm.mutate = vi.fn((_v, o) =>
      o.onSuccess({
        batch_id: "b1",
        rows: [
          { owner_kind: "agent", owner_id: "a1", owner_name: "Alpha", outcome: "queued", run_id: "r1", reason: null, message: null },
          { owner_kind: "agent", owner_id: "a2", owner_name: "Beta", outcome: "skipped", run_id: null, reason: "run_active", message: null },
        ],
      }),
    );
    renderIt();
    openModal();
    fireEvent.click(screen.getByRole("button", { name: "Confirm and start" }));
    const dlg = within(screen.getByRole("dialog"));
    // per-owner result rows after confirm
    expect(dlg.getByText("Queued")).toBeInTheDocument();
    expect(dlg.getByText(/Skipped: A run is already active/)).toBeInTheDocument();
    // the panel shows the batch the poll returns next
    h.batch.data = batch({});
    cleanup();
    renderIt();
    expect(screen.getByRole("heading", { name: /Run all batch/ })).toBeInTheDocument();
  });

  it("409 text", () => {
    setPlan([planRow({})]);
    h.confirm.isError = true;
    h.confirm.error = Object.assign(new Error("A batch is running"), { status: 409, code: "batch_active" });
    renderIt();
    openModal();
    expect(screen.getByText("A batch is already running")).toBeInTheDocument();
  });

  it("Esc closes the modal", () => {
    setPlan([planRow({})]);
    renderIt();
    openModal();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("panel shows latest interrupted batch on mount", () => {
    h.batch.data = batch({
      status: "interrupted", active: false, finished_at: "2026-05-29T09:20:00Z",
      items: [item({}), item({ owner_id: "a2", owner_name: "Beta", outcome: "skipped", reason: "run_active", run_id: null })],
      runs: [run({ status: "failed" })],
    });
    renderIt();
    expect(screen.getByRole("heading", { name: /Latest batch/ })).toBeInTheDocument();
    expect(screen.getByText("The batch was interrupted before it finished")).toBeInTheDocument();
    // the skipped item is a row too
    expect(screen.getByText("Beta")).toBeInTheDocument();
    expect(screen.getByText(/Skipped: A run is already active/)).toBeInTheDocument();
  });

  it("batch appears without reload when the poll returns one", () => {
    const view = renderIt();
    expect(screen.queryByText("Alpha", { selector: "td" })).not.toBeInTheDocument();
    h.batch.data = batch({});
    view.rerender(ui());
    expect(screen.getByRole("heading", { name: /Run all batch/ })).toBeInTheDocument();
    expect(screen.getByText("Alpha", { selector: "td" })).toBeInTheDocument();
  });

  it("announcement only on status change", () => {
    h.batch.data = batch({});
    const view = renderIt();
    const live = () => screen.getAllByRole("status").find((e) => e.getAttribute("aria-live") === "polite")!;
    // first load announces nothing
    expect(live()).toHaveTextContent("");
    // a poll with the same statuses announces nothing
    h.batch.data = batch({});
    view.rerender(ui());
    expect(live()).toHaveTextContent("");
    // a status change is announced once
    h.batch.data = batch({ runs: [run({ status: "done" })] });
    view.rerender(ui());
    expect(live()).toHaveTextContent("Security: Done");
  });

  it("skills: subset-only -> ran at, no lift, not never run", () => {
    h.dashboard.data = {
      cases_total: 5,
      agents: [agent("a1", "Alpha", 3, null)],
      recent_runs: [],
      skills: [
        { skill_id: "s1", name: "SubsetSkill", cases_active: 2, host_agent_name: "Host", last_run: run({ id: "x", owner_kind: "skill", scope: "subset", started_at: "2026-06-01T10:00:00Z" }), last_full: null },
        { skill_id: "s2", name: "FullSkill", cases_active: 2, host_agent_name: null, last_run: run({ id: "y", owner_kind: "skill" }), last_full: run({ id: "y", owner_kind: "skill", pairing: { lift: { recall: 0.1 }, effects: { helped: 3, hurt: 1 } } as never }) },
        { skill_id: "s3", name: "NeverSkill", cases_active: 0, host_agent_name: null, last_run: null, last_full: null },
      ],
    };
    renderIt();
    const rowOf = (n: string) => within(screen.getByText(n).closest("tr")!);
    // subset only: ran at shown, no lift, not "never run"
    expect(rowOf("SubsetSkill").getByText("2026-06-01 10:00")).toBeInTheDocument();
    expect(rowOf("SubsetSkill").getByText("No paired run yet")).toBeInTheDocument();
    expect(rowOf("SubsetSkill").queryByText("never run")).not.toBeInTheDocument();
    // full paired run: lift + helped/hurt
    expect(rowOf("FullSkill").getByText("+10.0 pts")).toBeInTheDocument();
    expect(rowOf("FullSkill").getByText("3 helped · 1 hurt")).toBeInTheDocument();
    // no finished run at all
    expect(rowOf("NeverSkill").getByText("never run")).toBeInTheDocument();
  });
});
