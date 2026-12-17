import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AttributedFinding, MultiRun, MultiRunRun } from "@devdigest/shared/contracts/multi-agent";
import messages from "../../../../../../../../../messages/en/multiAgentRun.json";

const mocks = vi.hoisted(() => ({ ids: [] as string[][] }));
vi.mock("@/lib/hooks/reviews", () => ({
  useRunEvents: (ids: string[]) => {
    mocks.ids.push(ids);
    return { events: [], running: ids.length > 0 };
  },
}));
vi.mock("@/lib/hooks/trace", () => ({
  useRunTrace: () => ({ data: { log: [{ t: "0", kind: "info", msg: "trace-line" }] } }),
}));
vi.mock("@/components/run-trace-drawer", () => ({
  RunTraceDrawer: (p: { runId: string; findings: { title: string }[] }) => (
    <div>
      drawer {p.runId}: {p.findings.map((f) => f.title).join(",")}
    </div>
  ),
}));

import { AgentColumns } from "./AgentColumns";

afterEach(() => {
  cleanup();
  mocks.ids = [];
});

const run = (o: Partial<MultiRunRun>): MultiRunRun => ({
  run_id: "r1", run_deleted: false, agent_id: "a", agent_name: "Sec", status: "running", error: null,
  duration_ms: null, tokens_in: null, tokens_out: null, cost_usd: null, findings_count: null, grounding: null,
  ...o,
});
const mr = (runs: MultiRunRun[]): MultiRun => ({ id: "m1", pr_id: "p1", ran_at: "", status: "running", runs });

const FINDINGS = [
  { attribution: { run_id: "r1" }, finding: { title: "mine" } },
  { attribution: { run_id: "r2" }, finding: { title: "other" } },
] as AttributedFinding[];

function ui(m: MultiRun) {
  const el = (x: MultiRun) => (
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={{ multiAgentRun: messages }}>
        <AgentColumns multiRun={x} findings={FINDINGS} prNumber={7} />
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
  const r = render(el(m));
  return { ...r, again: (x: MultiRun) => r.rerender(el(x)) };
}

describe("AgentColumns", () => {
  it("updates status label queued -> running -> done without remount", () => {
    const { again, container } = ui(mr([run({ status: "queued" })]));
    const live = () => container.querySelector("[aria-live]")?.textContent;
    expect(live()).toBe("Queued");
    again(mr([run({ status: "running" })]));
    expect(live()).toBe("Running");
    again(mr([run({ status: "done" })]));
    expect(live()).toBe("Done");
  });

  it("shows error and trace link for failed column while another is done", () => {
    ui(mr([run({ status: "failed", error: "boom" }), run({ run_id: "r2", agent_name: "Style", status: "done" })]));
    expect(screen.getByText("boom")).toBeTruthy();
    expect(screen.getByText("Done")).toBeTruthy();
    expect(screen.getAllByText("View trace")).toHaveLength(2);
  });

  it("deleted run has no trace link", () => {
    ui(mr([run({ run_id: null, run_deleted: true, status: null, agent_name: null })]));
    expect(screen.getByText("run deleted")).toBeTruthy();
    expect(screen.getByText("deleted agent")).toBeTruthy();
    expect(screen.queryByText("View trace")).toBeNull();
  });

  it("finished run opens no stream and shows the trace log; null cost shows no-data mark", () => {
    ui(mr([run({ status: "done" })]));
    expect(mocks.ids.every((ids) => ids.length === 0)).toBe(true);
    expect(screen.getByText("trace-line")).toBeTruthy();
    expect(screen.getByText(/Cost: —/)).toBeTruthy();
  });

  it("View trace opens the drawer with the findings of that run only", () => {
    ui(mr([run({ status: "done" })]));
    fireEvent.click(screen.getByText("View trace"));
    expect(screen.getByText("drawer r1: mine")).toBeTruthy();
  });

  it("running column opens exactly one stream for its run", () => {
    ui(mr([run({ status: "running" })]));
    expect(mocks.ids.every((ids) => ids.length === 1 && ids[0] === "r1")).toBe(true);
  });
});
