import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import skillsMessages from "../../../../../../../../messages/en/skills.json";
import evalMessages from "../../../../../../../../messages/en/eval.json";

const start = vi.fn();
const editorProps = vi.fn();
let agents: { id: string; name: string }[] = [];
let linkedIds: string[] = [];
let cases: unknown[] = [];

vi.mock("@/lib/hooks", () => ({
  useSkillLinkedAgents: () => ({ linked: agents.filter((a) => linkedIds.includes(a.id)), loading: false }),
  evalErrorCode: () => undefined,
  useEvalCases: () => ({ data: cases, isLoading: false }),
  useEvalOverview: () => ({ data: undefined }),
  useActiveEvalRuns: () => ({ data: [] }),
  useEvalRun: () => ({ data: undefined }),
  useStartEvalRun: () => ({ mutateAsync: start, isPending: false, variables: undefined }),
  useConfirmEvalCase: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteEvalCase: () => ({ mutate: vi.fn(), isPending: false }),
}));
// The real Case Editor owns "Run on save"; the stub exposes the hostAgentId it received.
vi.mock("@/components/eval-case-editor", () => ({
  EvalCaseEditor: (p: { hostAgentId?: string }) => {
    editorProps(p);
    return <div data-testid="editor">{p.hostAgentId ?? "none"}</div>;
  },
}));
// Run all opens the estimate dialog; the stub exposes the host it received.
vi.mock("@/components/eval-run-dialog", () => ({
  EvalRunDialog: (p: { hostAgentId?: string }) => <div data-testid="run-dialog">{p.hostAgentId}</div>,
}));
vi.mock("@/components/eval-run-detail", () => ({ EvalRunDetail: () => null }));
vi.mock("@/components/eval-compare", () => ({ EvalCompareModal: () => null }));

import { EvalsTab } from "./EvalsTab";

const skill = { id: "s1", name: "rubric" } as never;
const mk = (id: string, name: string) => ({
  id,
  name,
  status: "active",
  expected: { expectations: [], strict: true },
  last_result: null,
});

function setup() {
  render(
    <NextIntlClientProvider locale="en" messages={{ skills: skillsMessages, eval: evalMessages }}>
      <EvalsTab skill={skill} />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  start.mockReset();
  editorProps.mockReset();
});

describe("EvalsTab", () => {
  it("lists skill cases", () => {
    agents = [{ id: "a1", name: "reviewer" }];
    linkedIds = ["a1"];
    cases = [mk("c1", "stripe-key-leak"), mk("c2", "ssrf-webhook")];
    setup();
    // both skill cases are rendered
    expect(screen.getByText("stripe-key-leak")).toBeInTheDocument();
    expect(screen.getByText("ssrf-webhook")).toBeInTheDocument();
  });

  it("no linked agent disables every start", () => {
    agents = [{ id: "a1", name: "reviewer" }];
    linkedIds = [];
    cases = [mk("c1", "stripe-key-leak")];
    setup();
    // EC-29 message is shown
    expect(screen.getByText("Link this skill to an agent first")).toBeInTheDocument();
    // Run all and row Run are disabled
    expect(screen.getByRole("button", { name: /Run all/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Run stripe-key-leak" })).toBeDisabled();
  });

  it("changing host updates host_agent_id on row Run, Run all and Run on save", () => {
    agents = [
      { id: "a1", name: "alpha" },
      { id: "a2", name: "beta" },
    ];
    linkedIds = ["a1", "a2"];
    cases = [mk("c1", "stripe-key-leak")];
    setup();
    // default host is the first linked agent
    fireEvent.click(screen.getByRole("button", { name: /Run all/ }));
    expect(screen.getByTestId("run-dialog")).toHaveTextContent("a1");

    fireEvent.change(screen.getByLabelText("Host agent"), { target: { value: "a2" } });
    // after the change every start path carries the new host
    fireEvent.click(screen.getByRole("button", { name: /Run all/ }));
    expect(screen.getByTestId("run-dialog")).toHaveTextContent("a2");
    fireEvent.click(screen.getByRole("button", { name: "Run stripe-key-leak" }));
    expect(start).toHaveBeenLastCalledWith(expect.objectContaining({ case_ids: ["c1"], host_agent_id: "a2" }));
    // Case Editor (Run on save) receives the new host
    fireEvent.click(screen.getByRole("button", { name: /New eval case|New case/ }));
    expect(screen.getByTestId("editor")).toHaveTextContent("a2");
  });
});
