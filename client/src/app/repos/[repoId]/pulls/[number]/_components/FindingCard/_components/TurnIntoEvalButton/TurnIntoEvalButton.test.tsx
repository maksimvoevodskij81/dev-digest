import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import messages from "../../../../../../../../../../messages/en/eval.json";
import { TurnIntoEvalButton } from "./TurnIntoEvalButton";

vi.mock("next/navigation", () => ({ useParams: () => ({ repoId: "r1" }) }));
vi.mock("../../../../../../../../../lib/hooks/eval", () => ({
  useEvalDraft: () => ({
    data: {
      existing_case: null,
      draft: { owner_kind: "agent", owner_id: "a1", source: { pr_number: 3 } },
    },
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("../../../../../../../../../components/eval-case-editor", () => ({
  EvalCaseEditor: () => <div data-testid="case-editor" />,
}));

afterEach(cleanup);

const decided = { id: "f1", accepted_at: "2026-12-09T10:00:00Z", dismissed_at: null } as unknown as FindingRecord;

function renderInCard() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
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
});
