import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../messages/en/prReview.json";

const agents = ["a", "b", "c", "d", "e", "f"].map((id) => ({
  id,
  name: `Agent ${id}`,
  model: "m1",
  enabled: id !== "b",
}));
const mutateAsync = vi.fn();
let latest: { id: string } | null = null;

vi.mock("next/navigation", () => ({ useParams: () => ({ repoId: "r1" }) }));
vi.mock("../../../../../../../lib/hooks/agents", () => ({ useAgents: () => ({ data: agents }) }));
vi.mock("../../../../../../../lib/hooks/multi-agent", () => ({
  useStartMultiReview: () => ({ mutateAsync, isPending: false }),
  useLatestMultiRun: () => ({ data: { multi_run: latest } }),
}));

import { AgentPicker } from "./AgentPicker";

beforeEach(() => {
  latest = null;
  mutateAsync.mockReset();
});
afterEach(cleanup);

function open(props: Partial<React.ComponentProps<typeof AgentPicker>> = {}) {
  render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      <AgentPicker prId="pr1" {...props} />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByText("Run Review"));
}

describe("AgentPicker", () => {
  it("lists every agent incl. the disabled label; start disabled at 0", () => {
    open();
    expect(screen.getAllByRole("checkbox")).toHaveLength(6);
    expect(screen.getByText(/m1 · disabled/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run multi-agent review (0)" })).toBeDisabled();
  });

  it("posts the picked ids and reports run ids", async () => {
    mutateAsync.mockResolvedValue({ runs: [{ run_id: "x" }, { run_id: "y" }] });
    const onRunsStarted = vi.fn();
    open({ onRunsStarted });
    fireEvent.click(screen.getByLabelText(/Agent a/));
    fireEvent.click(screen.getByLabelText(/Agent b/));
    fireEvent.click(screen.getByRole("button", { name: "Run multi-agent review (2)" }));
    await waitFor(() => expect(onRunsStarted).toHaveBeenCalledWith(["x", "y"]));
    expect(mutateAsync).toHaveBeenCalledWith({ prId: "pr1", agentIds: ["a", "b"] });
  });

  it("shows the merged warning and still allows the run", () => {
    open({ warnMerged: true });
    expect(screen.getByText(/Already merged/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Agent a/));
    expect(screen.getByRole("button", { name: "Run multi-agent review (1)" })).toBeEnabled();
  });

  it("configure link carries pr and agents; latest link only when present", () => {
    latest = { id: "m9" };
    open();
    fireEvent.click(screen.getByLabelText(/Agent a/));
    expect(screen.getByText("Configure run").closest("a")).toHaveAttribute(
      "href",
      "/repos/r1/multi-agent?pr=pr1&agents=a&new=1",
    );
    expect(screen.getByText("Last multi-agent review").closest("a")).toHaveAttribute("href", "/repos/r1/multi-agent/m9");
  });

  it("disables unticked boxes once 5 are ticked", () => {
    open();
    for (const id of ["a", "b", "c", "d", "e"]) fireEvent.click(screen.getByLabelText(new RegExp(`Agent ${id}`)));
    expect(screen.getByLabelText(/Agent f/)).toBeDisabled();
    expect(screen.getByText("At most 5 agents per run")).toBeInTheDocument();
  });
});
