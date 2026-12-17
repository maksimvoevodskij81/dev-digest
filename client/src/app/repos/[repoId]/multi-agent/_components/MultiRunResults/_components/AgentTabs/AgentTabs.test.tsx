import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AttributedFinding, MultiRun, MultiRunRun } from "@devdigest/shared/contracts/multi-agent";
import messages from "../../../../../../../../../messages/en/multiAgentFindings.json";
import evalMessages from "../../../../../../../../../messages/en/eval.json";
import { AgentTabs } from "./AgentTabs";

const mutate = vi.fn();
vi.mock("next/navigation", () => ({ useParams: () => ({ repoId: "r1" }) }));
vi.mock("@/lib/hooks/reviews", () => ({ useFindingAction: () => ({ mutate, isPending: false }) }));
vi.mock("@/lib/hooks/eval", () => ({ useEvalDraft: () => ({ data: undefined, isError: false }) }));

afterEach(() => {
  cleanup();
  mutate.mockReset();
});

const run = (id: string | null, name: string | null, status: MultiRunRun["status"], error: string | null = null): MultiRunRun => ({
  run_id: id, run_deleted: id === null, agent_id: id, agent_name: name, status, error,
  duration_ms: null, tokens_in: null, tokens_out: null, cost_usd: null, findings_count: null, grounding: null,
});

const finding = (id: string, runId: string, extra: object = {}): AttributedFinding =>
  ({
    attribution: { finding_id: id, review_id: "rv", run_id: runId, agent_id: runId, agent_name: runId, source: "local" },
    finding: {
      id, title: `title-${id}`, severity: "WARNING", category: "bug", file: "src/a.ts", start_line: 3, end_line: 9,
      rationale: "why", suggestion: null, confidence: 0.8, review_id: "rv", accepted_at: null, dismissed_at: null,
      ...extra,
    },
  }) as unknown as AttributedFinding;

const mr = (runs: MultiRunRun[]): MultiRun => ({ id: "m1", pr_id: "pr1", ran_at: "2026-12-17T00:00:00Z", status: "done", runs });

const ui = (m: MultiRun, findings?: AttributedFinding[]) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ multiAgentFindings: messages, eval: evalMessages }}>
      <AgentTabs multiRun={m} findings={findings} />
    </NextIntlClientProvider>,
  );

describe("AgentTabs", () => {
  it("shows one tab per agent, including a deleted run with a unique key", () => {
    ui(mr([run("a", "sec", "done"), run("b", "style", "running"), run(null, null, null), run(null, null, null)]), []);
    expect(screen.getAllByRole("button", { name: /sec|style|Deleted agent/ })).toHaveLength(4);
  });

  it("shows detail, no suggested fix, and posts accept", () => {
    ui(mr([run("a", "sec", "done")]), [finding("f1", "a")]);
    // detail of the first finding is open by default
    expect(screen.getByText("80% conf")).toBeTruthy();
    expect(screen.getByText("No suggested fix")).toBeTruthy();
    expect(screen.getByText(/src\/a\.ts/).textContent).toContain("lines 3-9");
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(mutate).toHaveBeenCalledWith({ findingId: "f1", action: "accept", prId: "pr1" });
  });

  it("disables Turn into eval until decided and keeps Learn inert", () => {
    ui(mr([run("a", "sec", "done")]), [finding("f1", "a")]);
    expect((screen.getByRole("button", { name: /Turn into eval/i }) as HTMLButtonElement).disabled).toBe(true);
    const learn = screen.getByRole("button", { name: "Learn" }) as HTMLButtonElement;
    expect(learn.disabled).toBe(true);
    fireEvent.click(learn);
    expect(mutate).not.toHaveBeenCalled();
  });

  it("enables Turn into eval for a decided finding and shows its state", () => {
    ui(mr([run("a", "sec", "done")]), [finding("f1", "a", { accepted_at: "2026-12-17" })]);
    expect((screen.getByRole("button", { name: /Turn into eval/i }) as HTMLButtonElement).disabled).toBe(false);
    // the state is visible in the list and in the detail (AC-28), and can still be changed
    expect(screen.getAllByText("accepted")).toHaveLength(2);
    expect((screen.getByRole("button", { name: "Dismiss" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows the error of a failed run, not an empty list", () => {
    ui(mr([run("a", "sec", "failed", "no key")]), []);
    expect(screen.getByRole("alert").textContent).toContain("no key");
  });

  it("renders model text with <script> as text", () => {
    ui(mr([run("a", "sec", "done")]), [finding("f1", "a", { rationale: "<script>alert(1)</script>" })]);
    expect(document.querySelector("script")).toBeNull();
  });

  it("does not claim a clean result before the findings are loaded", () => {
    ui(mr([run("a", "sec", "done")]), undefined);
    expect(screen.getByText("No findings yet")).toBeTruthy();
    cleanup();
    ui(mr([run("a", "sec", "done")]), []);
    expect(screen.getByText("This agent found no problems.")).toBeTruthy();
  });

  it("shows the run deleted state", () => {
    ui(mr([run(null, null, null)]), []);
    expect(screen.getByText(/run was deleted/)).toBeTruthy();
  });
});
