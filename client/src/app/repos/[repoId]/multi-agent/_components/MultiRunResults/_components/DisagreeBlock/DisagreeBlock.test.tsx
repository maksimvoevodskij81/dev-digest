import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingGroup, MultiRunRun } from "@devdigest/shared/contracts/multi-agent";
import messages from "../../../../../../../../../messages/en/multiAgentDisagree.json";
import { DisagreeBlock } from "./DisagreeBlock";

afterEach(cleanup);

const run = (id: string, status: MultiRunRun["status"]): MultiRunRun => ({
  run_id: id, run_deleted: false, agent_id: id, agent_name: id, status, error: null,
  duration_ms: null, tokens_in: null, tokens_out: null, cost_usd: null, findings_count: null, grounding: null,
});
const RUNS = [run("a", "done"), run("b", "done"), run("c", "failed")];

const member = (agent: string | null, title: string) =>
  ({
    attribution: { finding_id: title, review_id: "r", run_id: "x", agent_id: agent, agent_name: agent, source: "local" },
    finding: { id: title, title, rationale: "because", severity: "WARNING" },
  }) as unknown as FindingGroup["members"][number];

const group = (key: string, conflict: boolean): FindingGroup => ({
  key, file: `${key}.ts`, start_line: 1, end_line: 4, is_conflict: conflict,
  members: [member("a", `title-${key}`), member(null, `gone-${key}`)],
  verdicts: [
    { agent_id: "a", agent_name: "a", run_status: "done", verdict: "flagged", max_severity: "CRITICAL", count: 2 },
    { agent_id: "b", agent_name: "b", run_status: "done", verdict: "did_not_flag", max_severity: null, count: 0 },
    { agent_id: "c", agent_name: "c", run_status: "failed", verdict: "no_result", max_severity: null, count: 0 },
  ],
});

const ui = (groups: FindingGroup[], runs = RUNS) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ multiAgentDisagree: messages }}>
      <DisagreeBlock groups={groups} runs={runs} />
    </NextIntlClientProvider>,
  );

describe("DisagreeBlock", () => {
  it("shows the three kinds of cells", () => {
    ui([group("g1", true)]);
    expect(screen.getByText(/critical/i).textContent).toContain("2");
    expect(screen.getByText("did not flag")).toBeInTheDocument();
    expect(screen.getByText("no result (failed)")).toBeInTheDocument();
  });

  it("says failed only about a failed run", () => {
    const g = group("g1", true);
    g.verdicts[2]!.run_status = "running";
    ui([g]);
    expect(screen.getByText("no result yet")).toBeInTheDocument();
    expect(screen.queryByText("no result (failed)")).toBeNull();
  });

  it("says there are no conflicts when there are no groups at all", () => {
    ui([]);
    expect(screen.getByText(/No conflicts/)).toBeInTheDocument();
  });

  it("toggle hides non-conflicts, then shows the empty state", () => {
    ui([group("g1", true), group("g2", false)]);
    expect(screen.getByText("g2.ts (lines 1-4)")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Show only conflicts"));
    expect(screen.queryByText("g2.ts (lines 1-4)")).toBeNull();
    cleanup();
    ui([group("g2", false)]);
    fireEvent.click(screen.getByLabelText("Show only conflicts"));
    expect(screen.getByText(/No conflicts/)).toBeInTheDocument();
  });

  it("needs two finished agents", () => {
    ui([group("g1", true)], [run("a", "done"), run("b", "failed")]);
    expect(screen.getByText(/at least two agents/)).toBeInTheDocument();
    expect(screen.queryByText("g1.ts (lines 1-4)")).toBeNull();
  });

  it("expanding shows member agents and titles", () => {
    ui([group("g1", true)]);
    fireEvent.click(screen.getByRole("button", { name: /g1\.ts.*Conflict/ }));
    expect(screen.getByText(/title-g1/)).toBeInTheDocument();
    expect(screen.getByText(/gone-g1/)).toBeInTheDocument();
  });
});
