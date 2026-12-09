import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../messages/en/eval.json";
import { AgentEvalDashboardView } from "./AgentEvalDashboardView";

const overviewCalls: unknown[][] = [];
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/eval-compare", () => ({
  EvalCompareModal: ({ baseRunId, headRunId }: { baseRunId: string; headRunId: string }) => (
    <div data-testid="compare">{baseRunId}-{headRunId}</div>
  ),
}));
vi.mock("@/lib/hooks", () => {
  const run = (id: string, at: string) => ({
    id, started_at: at, prompt_version_label: "v1", model: "m", dataset_version: 1, scope: "full", status: "done",
    metrics: { recall: 0.8, precision: 0.9, grounding_pass_rate: 0.9, cases_passed: 1, cases_total: 2 }, cost_usd: 0.1,
  });
  return {
    evalErrorCode: () => undefined,
    useAgents: () => ({ data: [{ id: "a1", name: "Security Reviewer" }] }),
    useStartEvalRun: () => ({ mutate: vi.fn(), isPending: false, error: null }),
    useEvalOverview: (...args: unknown[]) => {
      overviewCalls.push(args);
      return {
        isLoading: false,
        data: {
          owner_name: "Security Reviewer", cases_active: 3, active_run: null, alerts: [], latest_full: run("r2", "2026-05-02T00:00:00Z"),
          deltas: { recall: 0, precision: 0, grounding_pass_rate: 0 }, trend: [],
          history: [run("r2", "2026-05-02T00:00:00Z"), run("r1", "2026-05-01T00:00:00Z")],
        },
      };
    },
  };
});

afterEach(cleanup);

function setup() {
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      <AgentEvalDashboardView agentId="a1" />
    </NextIntlClientProvider>,
  );
}

describe("AgentEvalDashboardView", () => {
  it("default 30 days", () => {
    setup();
    expect(overviewCalls[0]).toEqual(["agent", "a1", 30]);
    expect((screen.getByDisplayValue("30 days") as HTMLSelectElement).value).toBe("30");
  });

  it("selecting range refetches with that range", () => {
    setup();
    fireEvent.change(screen.getByDisplayValue("30 days"), { target: { value: "all" } });
    expect(overviewCalls.at(-1)).toEqual(["agent", "a1", "all"]);
  });

  it("two selected runs -> Compare opens the modal oldest first", () => {
    setup();
    const boxes = screen.getAllByRole("checkbox");
    fireEvent.click(boxes[0]!);
    fireEvent.click(boxes[1]!);
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    expect(screen.getByTestId("compare")).toHaveTextContent("r1-r2");
  });
});
