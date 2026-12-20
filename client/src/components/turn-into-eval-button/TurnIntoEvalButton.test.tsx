import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import messages from "../../../messages/en/eval.json";
import ext from "../../../messages/en/externalFindings.json";
import { TurnIntoEvalButton } from "./TurnIntoEvalButton";

vi.mock("next/navigation", () => ({ useParams: () => ({ repoId: "r1" }) }));
const draftSpy = vi.fn();
let draftError: Error | null = null;
vi.mock("../../lib/hooks/agents", () => ({
  useAgents: () => ({ data: [{ id: "a1", name: "Security agent" }] }),
}));
vi.mock("../../lib/hooks/skills", () => ({
  useSkills: () => ({ data: [{ id: "s1", name: "Conventions" }] }),
}));
vi.mock("../../lib/hooks/eval", () => ({
  useEvalDraft: (...args: unknown[]) => {
    draftSpy(...args);
    if (draftError) return { data: undefined, isError: true, error: draftError, refetch: vi.fn() };
    return {
    data: {
      existing_case: null,
      draft: { owner_kind: "agent", owner_id: "a1", source: { pr_number: 3 } },
    },
    isError: false,
    refetch: vi.fn(),
    };
  },
}));
vi.mock("../eval-case-editor", () => ({
  EvalCaseEditor: () => <div data-testid="case-editor" />,
}));

afterEach(() => {
  cleanup();
  draftSpy.mockClear();
  draftError = null;
});

const decided = { id: "f1", accepted_at: "2026-12-09T10:00:00Z", dismissed_at: null } as unknown as FindingRecord;

const external = { ...decided, source: "copilot" } as unknown as FindingRecord;
const undecidedExternal = { id: "f2", source: "copilot", accepted_at: null, dismissed_at: null } as unknown as FindingRecord;

function renderExternal(f: FindingRecord) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages, externalFindings: ext }}>
      <TurnIntoEvalButton f={f} />
    </NextIntlClientProvider>,
  );
}

function renderInCard() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages, externalFindings: ext }}>
      <div data-testid="card" style={{ opacity: 0.6 }}>
        <TurnIntoEvalButton f={decided} />
      </div>
    </NextIntlClientProvider>,
  );
}

describe("TurnIntoEvalButton", () => {
  it("renders the Case Editor outside the (muted) FindingCard, directly in <body>", () => {
    renderInCard();
    fireEvent.click(screen.getByRole("button", { name: messages.finding.turnInto }));
    const editor = screen.getByTestId("case-editor");
    // the editor is portalled, so the card's opacity/stacking context cannot affect it
    expect(screen.getByTestId("card").contains(editor)).toBe(false);
    // its parent is <body> itself, not a node inside the card
    expect(editor.parentElement).toBe(document.body);
  });

  it("agent finding: no picker, draft requested without owner", () => {
    renderInCard();
    fireEvent.click(screen.getByRole("button", { name: messages.finding.turnInto }));
    expect(screen.queryByLabelText(ext.owner.label)).toBeNull();
    expect(draftSpy).toHaveBeenLastCalledWith("f1", true, undefined);
  });

  it("external finding: picker first, draft requested with the chosen owner", () => {
    renderExternal(external);
    fireEvent.click(screen.getByRole("button", { name: messages.finding.turnInto }));
    expect(draftSpy).not.toHaveBeenCalled();
    expect(screen.queryByTestId("case-editor")).toBeNull();
    fireEvent.change(screen.getByLabelText(ext.owner.label), { target: { value: "agent:a1" } });
    expect(draftSpy).toHaveBeenLastCalledWith("f1", true, { kind: "agent", id: "a1" });
    expect(screen.getByTestId("case-editor")).toBeTruthy();
  });

  it("422 reason is shown in an alert and no editor opens", () => {
    draftError = new Error("External findings cannot be turned into an eval case: no line");
    renderExternal(external);
    fireEvent.click(screen.getByRole("button", { name: messages.finding.turnInto }));
    fireEvent.change(screen.getByLabelText(ext.owner.label), { target: { value: "skill:s1" } });
    expect(screen.getByRole("alert").textContent).toContain("no line");
    expect(screen.queryByTestId("case-editor")).toBeNull();
  });

  it("undecided external finding: button disabled with the hint", () => {
    renderExternal(undecidedExternal);
    const btn = screen.getByRole("button", { name: messages.finding.turnInto }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(screen.getByText(messages.finding.acceptOrDismissFirst)).toBeTruthy();
  });
});
