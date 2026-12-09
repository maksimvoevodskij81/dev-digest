import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { EvalCaseDraft, EvalCaseDetail } from "@devdigest/shared/contracts/eval-pipeline";
import { ApiError } from "../../lib/api";
import messages from "../../../messages/en/eval.json";

const saveMutate = vi.fn();
const updateMutate = vi.fn();
const startMutate = vi.fn();
let storedCase: EvalCaseDetail | undefined;

vi.mock("../../lib/hooks/eval", async (orig) => ({
  ...(await orig<typeof import("../../lib/hooks/eval")>()),
  useSaveEvalCase: () => ({ mutateAsync: saveMutate }),
  useUpdateEvalCase: () => ({ mutateAsync: updateMutate }),
  useStartEvalRun: () => ({ mutateAsync: startMutate }),
  useEvalCase: () => ({ data: storedCase, isError: false, error: null }),
}));

import { EvalCaseEditor, type EvalCaseEditorProps } from "./EvalCaseEditor";

const DIFF = [
  "diff --git a/src/config.ts b/src/config.ts",
  "--- a/src/config.ts",
  "+++ b/src/config.ts",
  "@@ -10,2 +10,3 @@",
  " export const config = {",
  '+  stripeKey: "sk_live_x",',
  " };",
].join("\n");

const draft = (over: Partial<EvalCaseDraft> = {}): EvalCaseDraft => ({
  owner_kind: "agent",
  owner_id: "ag1",
  name: "hardcoded-stripe-key",
  input_diff: DIFF,
  input_files: null,
  input_meta: null,
  expected_output: null,
  notes: null,
  status: "active",
  source: {
    kind: "finding", finding_id: "11111111-1111-4111-8111-111111111111", review_id: "r1", pr_id: "p1",
    pr_number: 7, repo: "acme/pay", head_sha: "abc123", decision: "accepted", edited: false,
  },
  expected: {
    strict: false,
    expectations: [
      { id: "e1", kind: "must_find", file: "src/config.ts", start_line: 11, end_line: 11, severity: "CRITICAL", category: "security", note: null },
    ],
  },
  pr_meta: { title: "Add Stripe", body: "<b>bold</b> body" },
  warnings: [],
  ...over,
});

afterEach(() => {
  cleanup();
  saveMutate.mockReset();
  updateMutate.mockReset();
  startMutate.mockReset();
  storedCase = undefined;
});

function setup(props: Partial<EvalCaseEditorProps> = {}) {
  const onClose = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      <EvalCaseEditor owner={{ kind: "agent", id: "ag1", name: "Security Reviewer" }} onClose={onClose} {...props} />
    </NextIntlClientProvider>,
  );
  return { onClose };
}

const saveBtn = () => screen.getByRole("button", { name: "Save" });

describe("EvalCaseEditor", () => {
  it("from-finding prefill: name, diff, must_find expectation and JSON view are filled", () => {
    setup({ draft: draft() });
    expect(screen.getByLabelText("Name *")).toHaveValue("hardcoded-stripe-key");
    expect(screen.getByRole("textbox", { name: "Diff" })).toHaveValue(DIFF);
    expect(screen.getByLabelText("Start line")).toHaveValue(11);
    expect(screen.getByRole("status")).toHaveTextContent("valid JSON");
    expect(screen.getByLabelText("Expected output")).toHaveTextContent('"kind": "must_find"');
    expect(saveBtn()).toBeEnabled();
  });

  it("shows the Draft label for a dismissed finding and sends confirm when toggled", async () => {
    saveMutate.mockResolvedValue({ id: "c1", status: "active" });
    const d = draft({
      status: "draft",
      source: { ...draft().source, decision: "dismissed" },
      expected: { strict: false, expectations: [{ ...draft().expected.expectations[0]!, kind: "must_not_flag" }] },
    });
    const { onClose } = setup({ draft: d });
    expect(screen.getByText("Draft - confirm that this finding is a false positive")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "I confirm this finding is a false positive" }));
    fireEvent.click(saveBtn());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(saveMutate.mock.calls[0]![0]).toMatchObject({ confirm: true, preview_decision: "dismissed" });
  });

  it("editing the diff clears the outside-diff block", () => {
    const d = draft({
      expected: { strict: false, expectations: [{ ...draft().expected.expectations[0]!, start_line: 50, end_line: 50 }] },
    });
    setup({ draft: d });
    expect(screen.getByRole("alert")).toHaveTextContent("points outside the diff");
    expect(saveBtn()).toBeDisabled();
    // pasting a diff whose hunk covers line 50 fixes the expectation
    const fixed = DIFF.replace("@@ -10,2 +10,3 @@", "@@ -49,2 +49,3 @@");
    fireEvent.change(screen.getByRole("textbox", { name: "Diff" }), { target: { value: fixed } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(saveBtn()).toBeEnabled();
    expect(screen.getByText(/Diff edited/)).toBeInTheDocument();
  });

  it("save sends preview_head_sha and preview_decision", async () => {
    saveMutate.mockResolvedValue({ id: "c1", status: "active" });
    const { onClose } = setup({ draft: draft() });
    fireEvent.click(saveBtn());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(saveMutate.mock.calls[0]![0]).toMatchObject({
      name: "hardcoded-stripe-key",
      finding_id: "11111111-1111-4111-8111-111111111111",
      preview_head_sha: "abc123",
      preview_decision: "accepted",
    });
  });

  it("409 shows regenerate and Regenerate calls onRegenerate", async () => {
    saveMutate.mockRejectedValue(new ApiError("conflict", 409));
    const onRegenerate = vi.fn().mockResolvedValue(undefined);
    setup({ draft: draft(), onRegenerate });
    fireEvent.click(saveBtn());
    expect(await screen.findByText("PR changed, regenerate the preview")).toBeInTheDocument();
    expect(saveBtn()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    await waitFor(() => expect(onRegenerate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText("PR changed, regenerate the preview")).toBeNull());
  });

  it("Run on save sends case_ids and host_agent_id", async () => {
    saveMutate.mockResolvedValue({ id: "c9", status: "active" });
    startMutate.mockResolvedValue({});
    const { onClose } = setup({ draft: draft(), hostAgentId: "host1" });
    fireEvent.click(screen.getByRole("switch", { name: "Run on save" }));
    fireEvent.click(saveBtn());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(startMutate).toHaveBeenCalledWith({ case_ids: ["c9"], host_agent_id: "host1" });
  });

  it("422 and start errors by code are shown inline as text", async () => {
    saveMutate.mockRejectedValue(new ApiError("Name is empty", 422));
    setup({ draft: draft() });
    fireEvent.click(saveBtn());
    expect(await screen.findByRole("alert")).toHaveTextContent("Name is empty");
  });

  it("<b> renders literally", () => {
    setup({ draft: draft({ name: "<b>x</b>" }) });
    fireEvent.click(screen.getByRole("button", { name: "PR meta" }));
    expect(screen.getByLabelText("Body")).toHaveValue("<b>bold</b> body");
    expect(screen.getByLabelText("Expected output").querySelector("b")).toBeNull();
    expect(screen.getByRole("dialog").querySelector("b")).toBeNull();
    expect(screen.getByText(/Eval case · <b>x<\/b>/)).toBeInTheDocument();
  });

  it("edit mode shows status, source gone and last result; Run case sends host agent", async () => {
    storedCase = {
      ...draft(), id: "c5", created_at: "", updated_at: "",
      last_result: { run_id: "r1", ran_at: "", pass: true, expected_must_find: 1, got_findings: 1, error: null },
    } as unknown as EvalCaseDetail;
    startMutate.mockResolvedValue({});
    const { onClose } = setup({ caseId: "c5", hostAgentId: "h1", sourceHref: null });
    expect(screen.getByText("Source no longer available")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Last run passed")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run case" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(startMutate).toHaveBeenCalledWith({ case_ids: ["c5"], host_agent_id: "h1" });
  });

  it("Esc closes and focus returns to opener", () => {
    function Host() {
      const [open, setOpen] = React.useState(false);
      return (
        <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
          <button onClick={() => setOpen(true)}>open editor</button>
          {open && <EvalCaseEditor owner={{ kind: "agent", id: "a" }} onClose={() => setOpen(false)} />}
        </NextIntlClientProvider>
      );
    }
    render(<Host />);
    const opener = screen.getByRole("button", { name: "open editor" });
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener).toHaveFocus();
  });
});
