import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../messages/en/eval.json";
import { EvalCompareModal } from "./EvalCompareModal";

const mutateAsync = vi.fn();
let compare: Record<string, unknown> | undefined;
vi.mock("@/lib/hooks", () => ({
  useEvalCompare: () => ({ data: compare, isLoading: false, error: null }),
  usePromoteEvalRun: () => ({ mutateAsync, isPending: false }),
}));

function run(id: string, label: string) {
  return {
    id,
    owner_kind: "agent",
    owner_id: "a1",
    prompt_version_label: label,
    metrics: { recall: 0.78, precision: 0.93, grounding_pass_rate: 0.94 },
    cost_usd: 0.21,
  };
}
function view(over: Record<string, unknown> = {}) {
  return {
    base: run("r6", "v6"),
    head: { ...run("r7", "v7"), metrics: { recall: 0.82, precision: 0.91, grounding_pass_rate: 0.95 }, cost_usd: 0.23 },
    same_case_set: true,
    deltas: { recall: 0.04, precision: -0.02, grounding_pass_rate: 0.01, cost_usd: 0.02 },
    case_changes: [{ case_id: "c1", case_name: "stripe-key", base: "fail", head: "pass" }],
    config_changes: [],
    prompt_base: "keep\nold line",
    prompt_head: "keep\nnew line",
    is_current: { base: false, head: false },
    ...over,
  };
}

function setup(onClose = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      <button>Compare</button>
      <EvalCompareModal baseRunId="r6" headRunId="r7" onClose={onClose} />
    </NextIntlClientProvider>,
  );
  return onClose;
}

afterEach(() => {
  cleanup();
  mutateAsync.mockReset();
});

describe("EvalCompareModal", () => {
  it("shows deltas with sign and +/- prompt diff lines", () => {
    compare = view();
    setup();
    // deltas carry an explicit sign, not only colour
    expect(screen.getByText("+4%")).toBeInTheDocument();
    expect(screen.getByText("-2%")).toBeInTheDocument();
    // removed and added lines carry - and + markers
    expect(screen.getByText("- old line")).toBeInTheDocument();
    expect(screen.getByText("+ new line")).toBeInTheDocument();
    expect(screen.queryByText(messages.compare.differentCaseSets)).toBeNull();
  });

  it("warning when same_case_set false", () => {
    compare = view({ same_case_set: false });
    setup();
    expect(screen.getByText(messages.compare.differentCaseSets)).toBeInTheDocument();
  });

  it("2 001 lines -> too large note, both texts side by side", () => {
    const big = Array.from({ length: 2001 }, (_, i) => `l${i}`).join("\n");
    compare = view({ prompt_base: big, prompt_head: "short" });
    setup();
    expect(screen.getByText(messages.compare.diffTooLarge)).toBeInTheDocument();
    expect(screen.getByText("short")).toBeInTheDocument();
  });

  it("Already current disables Promote", () => {
    compare = view({ is_current: { base: false, head: true } });
    setup();
    expect(screen.getByRole("button", { name: "Promote v7" })).toBeDisabled();
    expect(screen.getByText(messages.compare.alreadyCurrent)).toBeInTheDocument();
  });

  it("confirm promotes chosen run", async () => {
    compare = view();
    mutateAsync.mockResolvedValue({ owner_kind: "agent", owner_id: "a1", new_version: 8 });
    const onClose = setup();
    // choose the older run, then confirm in the second dialog
    fireEvent.click(screen.getByRole("radio", { name: "v6" }));
    fireEvent.click(screen.getByRole("button", { name: "Promote v6" }));
    expect(mutateAsync).not.toHaveBeenCalled();
    const dialog = screen.getByText(messages.compare.promoteConfirm).closest('[role="dialog"]') as HTMLElement;
    fireEvent.click(within(dialog).getByRole("button", { name: "Promote v6" }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith("r6"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("<script> as text", () => {
    compare = view({ prompt_head: "<script>alert(1)</script>", prompt_base: "" });
    setup();
    expect(screen.getByText("+ <script>alert(1)</script>")).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
  });

  it("Esc closes and focus returns to the Compare button", () => {
    compare = view();
    const trigger = () => screen.getByRole("button", { name: "Compare" });
    function Host() {
      const [open, setOpen] = React.useState(false);
      return (
        <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
          <button onClick={() => setOpen(true)}>Compare</button>
          {open && <EvalCompareModal baseRunId="r6" headRunId="r7" onClose={() => setOpen(false)} />}
        </NextIntlClientProvider>
      );
    }
    render(<Host />);
    trigger().focus();
    fireEvent.click(trigger());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(trigger()).not.toHaveFocus();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger()).toHaveFocus();
  });
});
