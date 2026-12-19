/**
 * RunHistory — the badge must reflect the review OUTCOME, not the run lifecycle.
 * Regression guard for the "green ✓ done on a run that found 5 blockers" bug:
 * a settled run is colored/labelled by its denormalized blocker/finding counts,
 * and shows the review score ring.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { RunSummary } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/prReview.json";
import runsMessages from "../../../../../../../../messages/en/runs.json";
import { RunHistory } from "./RunHistory";

afterEach(cleanup);

function run(o: Partial<RunSummary>): RunSummary {
  return {
    run_id: "run-1",
    agent_id: "a1",
    agent_name: "Security Reviewer",
    provider: "openrouter",
    model: "deepseek/deepseek-v4-flash",
    status: "done",
    error: null,
    duration_ms: 1000,
    tokens_in: 100,
    tokens_out: 50,
    findings_count: 0,
    grounding: "0/0 passed",
    ran_at: "2026-06-11T18:44:34.000Z",
    score: null,
    blockers: null,
    ...o,
  };
}

function renderRuns(runs: RunSummary[]) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages, runs: runsMessages }}>
      <RunHistory runs={runs} onOpenTrace={() => {}} />
    </NextIntlClientProvider>,
  );
}

describe("RunHistory — outcome badge", () => {
  it("a done run WITH blockers reads 'rejected' (never green 'done') + shows the score ring", () => {
    renderRuns([run({ status: "done", findings_count: 5, blockers: 5, score: 0 })]);
    expect(screen.getByText("rejected")).toBeInTheDocument();
    expect(screen.queryByText("done")).not.toBeInTheDocument();
    expect(screen.getByText("0")).toBeInTheDocument(); // CircularScore renders the number
    expect(screen.getByText(/5 blockers/)).toBeInTheDocument();
  });

  it("a clean done run reads 'approved'", () => {
    renderRuns([run({ status: "done", findings_count: 0, blockers: 0, score: 95 })]);
    expect(screen.getByText("approved")).toBeInTheDocument();
    expect(screen.getByText("95")).toBeInTheDocument();
  });

  it("a done run with non-blocking findings reads 'reviewed'", () => {
    renderRuns([run({ status: "done", findings_count: 3, blockers: 0, score: 72 })]);
    expect(screen.getByText("reviewed")).toBeInTheDocument();
    expect(screen.queryByText(/blockers/)).not.toBeInTheDocument();
  });

  it("a failed run reads 'error'", () => {
    renderRuns([run({ status: "failed", error: "boom", score: null, blockers: null })]);
    expect(screen.getByText("error")).toBeInTheDocument();
  });

  it("a running run reads 'running'", () => {
    renderRuns([run({ status: "running", score: null, blockers: null })]);
    expect(screen.getByText("running")).toBeInTheDocument();
  });
});

describe("RunHistory — run cost", () => {
  it("shows tokens and cost of a finished run next to its time", () => {
    renderRuns([{ ...run({ tokens_in: 4977, tokens_out: 553 }), cost_usd: 0.00018 } as RunSummary]);
    expect(screen.getByText("5530 tok · $0.00018")).toBeInTheDocument();
  });

  it("shows a dash for the cost of a run without one, nothing for a running run", () => {
    const { unmount } = renderRuns([run({})]);
    expect(screen.getByText("150 tok · —")).toBeInTheDocument();
    unmount();
    renderRuns([run({ status: "running" })]);
    expect(screen.queryByText(/ tok · /)).not.toBeInTheDocument();
  });
});

describe("RunHistory — work profile label", () => {
  // AC-24: a remapped work run shows the label and "configured X -> ran Y".
  it("shows 'Work profile' and the remap for a remapped work run", () => {
    renderRuns([
      run({
        provider: "anthropic",
        model: "claude-sonnet-5-5",
        profile: "work",
        remapped_from_provider: "openrouter",
        remapped_from_model: "deepseek/deepseek-v4-flash",
      }),
    ]);
    expect(screen.getByText("Work profile")).toBeInTheDocument();
    expect(
      screen.getByText("configured openrouter/deepseek/deepseek-v4-flash -> ran anthropic/claude-sonnet-5-5"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Work profile run, configured openrouter/)).toBeInTheDocument();
  });

  // AC-33: a personal run remapped to OpenRouter shows the personal label and the remap.
  it("shows 'Personal profile' and the remap for a remapped personal run", () => {
    renderRuns([
      run({
        provider: "openrouter",
        model: "anthropic/claude-sonnet-5-5",
        profile: "personal",
        remapped_from_provider: "anthropic",
        remapped_from_model: "claude-sonnet-5-5",
      }),
    ]);
    // expected: personal label plus "configured X -> ran Y"; never the work label
    expect(screen.getByText("Personal profile")).toBeInTheDocument();
    expect(screen.queryByText("Work profile")).not.toBeInTheDocument();
    expect(
      screen.getByText("configured anthropic/claude-sonnet-5-5 -> ran openrouter/anthropic/claude-sonnet-5-5"),
    ).toBeInTheDocument();
  });

  // AC-23 / EC-18: personal and old runs look as before.
  it("shows no label for personal runs or runs without a profile", () => {
    renderRuns([run({ run_id: "r1", profile: "personal" }), run({ run_id: "r2" })]);
    // expected: no badge of either kind
    expect(screen.queryByText("Work profile")).not.toBeInTheDocument();
    expect(screen.queryByText("Personal profile")).not.toBeInTheDocument();
  });
});
