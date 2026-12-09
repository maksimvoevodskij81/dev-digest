import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../messages/en/eval.json";
import { EvalCasesPanel } from "./EvalCasesPanel";

const start = vi.fn();
const confirm = vi.fn();
const del = vi.fn();
let cases: unknown[] = [];
const editorProps = vi.fn();

vi.mock("@/lib/hooks", () => ({
  evalErrorCode: (e: { code?: string }) => e?.code,
  useEvalCases: () => ({ data: cases, isLoading: false }),
  useEvalOverview: () => ({ data: undefined }),
  useActiveEvalRuns: () => ({ data: [] }),
  useStartEvalRun: () => ({ mutateAsync: start, isPending: false, variables: undefined }),
  useConfirmEvalCase: () => ({ mutate: confirm, isPending: false }),
  useDeleteEvalCase: () => ({ mutate: del, isPending: false }),
}));
vi.mock("../eval-case-editor", () => ({
  EvalCaseEditor: (p: Record<string, unknown>) => {
    editorProps(p);
    return <div data-testid="editor" />;
  },
}));
vi.mock("../eval-run-detail", () => ({ EvalRunDetail: () => null }));
vi.mock("../eval-compare", () => ({ EvalCompareModal: () => null }));

const result = (over: object = {}) => ({ run_id: "r", ran_at: "", pass: true, expected_must_find: 1, got_findings: 1, error: null, ...over });
const mk = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  name,
  status: "active",
  expected: { expectations: [{ id: "e", kind: "must_find", file: "a.ts", start_line: 1, end_line: 2, severity: "critical", category: "security", note: null }], strict: false },
  last_result: null,
  ...over,
});

function setup(props: Partial<React.ComponentProps<typeof EvalCasesPanel>> = {}) {
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      <EvalCasesPanel owner={{ kind: "skill", id: "s1", name: "rubric" }} {...props} />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  start.mockReset();
  confirm.mockReset();
  del.mockReset();
  editorProps.mockReset();
});

describe("EvalCasesPanel", () => {
  it("row: expected 1 finding, got 0; strict label empty []", () => {
    cases = [
      mk("c1", "missing-retry", { last_result: result({ pass: false, got_findings: 0 }) }),
      mk("c2", "clean", { expected: { expectations: [], strict: true }, last_result: result({ expected_must_find: 0, got_findings: 0 }) }),
    ];
    setup();
    expect(screen.getByText("expected 1 · got 0")).toBeInTheDocument();
    expect(screen.getByText("empty []")).toBeInTheDocument();
    expect(screen.getByText("CRITICAL · security")).toBeInTheDocument();
    expect(screen.getByText("1 of 2 passing")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Fail" })).toBeInTheDocument();
  });

  it("draft Confirm", () => {
    cases = [mk("d1", "draft-case", { status: "draft" })];
    setup();
    expect(screen.getByText(/Draft/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Run draft-case" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(confirm).toHaveBeenCalledWith("d1");
  });

  it("delete confirm", () => {
    cases = [mk("c1", "stripe")];
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Delete stripe" }));
    expect(del).not.toHaveBeenCalled();
    expect(screen.getByText(messages.evalsTab.deleteConfirm)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(del.mock.calls[0]![0]).toBe("c1");
  });

  it("empty state", () => {
    cases = [];
    setup();
    expect(screen.getByText(messages.evalsTab.emptyState)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Run all/ })).toBeDisabled();
  });

  it("with hostAgentId: row Run and Run all send host_agent_id, and the editor gets it", async () => {
    cases = [mk("c1", "stripe")];
    start.mockResolvedValue({});
    setup({ hostAgentId: "h1" });
    fireEvent.click(screen.getByRole("button", { name: "Run stripe" }));
    await waitFor(() => expect(start).toHaveBeenCalledWith({ case_ids: ["c1"], host_agent_id: "h1" }));
    fireEvent.click(screen.getByRole("button", { name: "Run all" }));
    await waitFor(() => expect(start).toHaveBeenLastCalledWith({ host_agent_id: "h1" }));
    fireEvent.click(screen.getByRole("button", { name: "New case" }));
    expect(editorProps.mock.calls[0]![0]).toMatchObject({ hostAgentId: "h1", owner: { kind: "skill", id: "s1" } });
  });

  it("startDisabled disables row Run and Run all", () => {
    cases = [mk("c1", "stripe")];
    setup({ startDisabled: true, hostAgentId: undefined });
    expect(screen.getByRole("button", { name: "Run stripe" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Run all" })).toBeDisabled();
  });

  it("missing_api_key shown as text", async () => {
    cases = [mk("c1", "stripe")];
    start.mockRejectedValue(Object.assign(new Error("boom"), { code: "missing_api_key" }));
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Run all" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(messages.dashboard.skipped.missing_api_key);
  });
});
