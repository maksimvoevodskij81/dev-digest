import React from "react";
import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalRunEstimate } from "@devdigest/shared/contracts/eval-pipeline.js";
import messages from "../../../messages/en/eval.json";
import { EvalRunDialog } from "./EvalRunDialog";

const get = vi.fn();
const post = vi.fn();
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  api: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
}));

function est(over: Partial<EvalRunEstimate> = {}): EvalRunEstimate {
  return {
    owner_kind: "agent",
    owner_id: "a1",
    host_agent_id: null,
    provider: "openai",
    model: "gpt-x",
    cases: 8,
    trials: 1,
    arms: 1,
    executions: 8,
    per_execution: { cost_usd: 0.0005, duration_ms: 3000 },
    cost_usd: 0.004,
    duration_ms: 24000,
    basis: { source: "owner_model", runs_used: 3 },
    blocking: null,
    notices: [],
    ...over,
  };
}

function setup(kind: "agent" | "skill" = "agent", props: { hostAgentId?: string } = {}) {
  const onStarted = vi.fn();
  const onClose = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const opener = document.createElement("button");
  document.body.appendChild(opener);
  opener.focus();
  const view = render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        <EvalRunDialog owner={{ kind, id: "a1" }} onStarted={onStarted} onClose={onClose} {...props} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { onStarted, onClose, opener, qc, ...view };
}

const startBtn = () => screen.getByRole("button", { name: "Start run" }) as HTMLButtonElement;

beforeEach(() => {
  get.mockReset();
  post.mockReset();
});
afterEach(cleanup);

describe("EvalRunDialog", () => {
  it("trials change updates executions and cost", async () => {
    get.mockImplementation(async (url: string) =>
      url.includes("trials=2") ? est({ trials: 2, executions: 16, cost_usd: 0.008 }) : est(),
    );
    setup();
    expect(await screen.findByText(/8 cases × 1 trial = 8 executions/)).toBeTruthy();
    expect(screen.getByText("$0.0040")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Trials per case"), { target: { value: "2" } });
    expect(await screen.findByText(/8 cases × 2 trials = 16 executions/)).toBeTruthy();
    expect(screen.getByText("$0.0080")).toBeTruthy();
  });

  it("no history text", async () => {
    get.mockResolvedValue(est({ basis: { source: "none", runs_used: 0 }, cost_usd: null, duration_ms: null }));
    setup();
    expect(await screen.findByText("No history for gpt-x yet, so there is no estimate")).toBeTruthy();
    expect(startBtn().disabled).toBe(false);
  });

  it("run_active -> Start disabled + reason", async () => {
    get.mockResolvedValue(est({ blocking: { reason: "run_active", active_run_id: "r9" } }));
    setup();
    expect(await screen.findByText("A run is already active")).toBeTruthy();
    expect(startBtn().disabled).toBe(true);
  });

  it("no host -> Start disabled, no provider/model shown", async () => {
    get.mockResolvedValue(
      est({ provider: null, model: null, host_agent_id: null, blocking: { reason: "no_host_agent", active_run_id: null } }),
    );
    setup("skill");
    expect(await screen.findByText("No agent is linked to this skill")).toBeTruthy();
    expect(startBtn().disabled).toBe(true);
    expect(screen.queryByText(/gpt-x|null/)).toBeNull();
  });

  it("host unlinked while open -> refetch shows no_host_agent, Start disabled", async () => {
    get.mockResolvedValueOnce(est({ owner_kind: "skill", arms: 2, executions: 16 }));
    const { qc } = setup("skill", { hostAgentId: "h1" });
    await waitFor(() => expect(startBtn().disabled).toBe(false));
    get.mockResolvedValue(
      est({ provider: null, model: null, blocking: { reason: "no_host_agent", active_run_id: null } }),
    );
    await qc.refetchQueries({ queryKey: ["eval"] });
    expect(await screen.findByText("No agent is linked to this skill")).toBeTruthy();
    expect(startBtn().disabled).toBe(true);
  });

  it("estimate request error -> Start disabled + retry", async () => {
    get.mockRejectedValueOnce(new Error("boom"));
    setup();
    expect(await screen.findByText("Could not calculate the estimate")).toBeTruthy();
    expect(startBtn().disabled).toBe(true);
    get.mockResolvedValue(est());
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(startBtn().disabled).toBe(false));
  });

  it("Start disabled while the estimate for new trials is loading", async () => {
    get.mockResolvedValueOnce(est());
    setup();
    await waitFor(() => expect(startBtn().disabled).toBe(false));
    get.mockReturnValue(new Promise(() => {}));
    fireEvent.change(screen.getByLabelText("Trials per case"), { target: { value: "3" } });
    expect(await screen.findByText("Calculating the estimate…")).toBeTruthy();
    expect(startBtn().disabled).toBe(true);
  });

  it("skill 8 x 1 x 2 = 16", async () => {
    get.mockResolvedValue(est({ owner_kind: "skill", arms: 2, executions: 16 }));
    setup("skill");
    expect(await screen.findByText(/8 cases × 1 trial × 2 arms = 16 executions/)).toBeTruthy();
  });

  it("$0.0036", async () => {
    get.mockResolvedValue(est({ cost_usd: 0.0036 }));
    setup();
    expect(await screen.findByText("$0.0036")).toBeTruthy();
  });

  it("Start sends the quote", async () => {
    get.mockResolvedValue(est());
    post.mockResolvedValue({ id: "r1" });
    const { onStarted } = setup("agent", { hostAgentId: "h1" });
    await waitFor(() => expect(startBtn().disabled).toBe(false));
    fireEvent.click(startBtn());
    await waitFor(() => expect(onStarted).toHaveBeenCalled());
    expect(post.mock.calls[0]![1]).toEqual({
      trials: 1,
      host_agent_id: "h1",
      estimate: { cost_usd: 0.004, duration_ms: 24000, executions: 8 },
    });
  });

  it("Esc closes, focus returns", async () => {
    get.mockResolvedValue(est());
    const { onClose, opener, unmount } = setup();
    await screen.findByText(/executions/);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
    unmount();
    expect(document.activeElement).toBe(opener);
  });
});
