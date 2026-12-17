import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../messages/en/multiAgentConfigure.json";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const mocks = vi.hoisted(() => ({
  estimate: undefined as unknown,
  files: [{ path: "a.ts" }] as unknown[],
  mutate: vi.fn(),
}));
vi.mock("../../../../../../lib/hooks", () => ({
  useAgents: () => ({
    data: [
      { id: "a1", name: "Security", enabled: true },
      { id: "a2", name: "Style", enabled: false },
    ],
  }),
  usePulls: () => ({ data: [{ id: "p1", number: 1, title: "First" }, { id: "p2", number: 2, title: "Second" }] }),
  usePullDetail: () => ({ data: { files: mocks.files } }),
  useLatestMultiRun: (id: string | null) => ({ data: { multi_run: id === "p2" ? { id: "m1", ran_at: "2026-12-17T10:00:00Z" } : null } }),
  useRunEstimate: () => ({ data: mocks.estimate }),
  useStartMultiReview: () => ({ mutate: mocks.mutate, isPending: false, isError: false }),
}));

import { ConfigureRun } from "./ConfigureRun";

beforeEach(() => {
  mocks.files = [{ path: "a.ts" }];
  mocks.estimate = undefined;
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const ui = (props = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ multiAgentConfigure: messages }}>
      <ConfigureRun repoId="r1" {...props} />
    </NextIntlClientProvider>,
  );

describe("ConfigureRun", () => {
  it("shows no history, null cost as a dash, partial total and the server total time", () => {
    mocks.estimate = {
      agents: [
        { agent_id: "a1", sample_size: 0, mean_duration_ms: null, mean_cost_usd: null, cost_partial: false },
        { agent_id: "a2", sample_size: 3, mean_duration_ms: 20000, mean_cost_usd: null, cost_partial: true },
      ],
      total: { agents: 2, duration_ms: 65000, cost_usd: null, partial: true },
    };
    ui({ initialPrId: "p1", initialAgentIds: ["a1", "a2"] });
    // a1 has no history; a2 cost is null -> "—", never "$0.00".
    expect(screen.getByText("no history")).toBeTruthy();
    expect(screen.getByText(/Cost: —.*based on 3 runs/)).toBeTruthy();
    expect(screen.queryByText(/\$0/)).toBeNull();
    // total time comes from the server value (65s, not 20s + 0)
    expect(screen.getByText(/Total: Time: 1m 05s/)).toBeTruthy();
    expect(screen.getByText(/partial/)).toBeTruthy();
  });

  it("links the last multi-agent review of the chosen PR (AC-42)", () => {
    ui({ initialPrId: "p1" });
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.change(screen.getByLabelText("Pull request"), { target: { value: "p2" } });
    expect(screen.getByRole("link").getAttribute("href")).toBe("/repos/r1/multi-agent/m1");
  });

  it("warns on an empty diff and disables start", () => {
    mocks.files = [];
    ui({ initialPrId: "p1", initialAgentIds: ["a1"] });
    expect(screen.getByRole("alert").textContent).toMatch(/diff .* is not loaded/);
    expect((screen.getByRole("button", { name: /Run multi-agent review/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("preselects PR and agents from props and navigates to the results after start", () => {
    ui({ initialPrId: "p2", initialAgentIds: ["a2", "deleted-agent"] });
    // a disabled agent stays visible and selectable; an unknown id is dropped
    expect((screen.getByLabelText("Pull request") as HTMLSelectElement).value).toBe("p2");
    expect((screen.getByLabelText(/Style/) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText(/Security/) as HTMLInputElement).checked).toBe(false);
    mocks.mutate.mockImplementation((_v, o) => o.onSuccess({ multi_run_id: "m9" }));
    fireEvent.click(screen.getByRole("button", { name: "Run multi-agent review (1)" }));
    expect(mocks.mutate).toHaveBeenCalledWith({ prId: "p2", agentIds: ["a2"] }, expect.anything());
    expect(push).toHaveBeenCalledWith("/repos/r1/multi-agent/m9");
  });
});
