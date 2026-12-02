import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord, Severity } from "@devdigest/shared";
import messages from "../../../../messages/en/prReview.json";
import { CodeLine } from "./CodeLine";

afterEach(cleanup);

function mk(severity: Severity): FindingRecord {
  return {
    id: `f-${severity}`,
    severity,
    category: "bug",
    title: "t",
    file: "a.ts",
    start_line: 5,
    end_line: 5,
    rationale: "r",
    suggestion: null,
    confidence: 0.9,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
  } as FindingRecord;
}

function renderLine(findings?: FindingRecord[], show = false) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      <CodeLine
        ln={{ kind: "add", text: "const x = 1", newNo: 5 }}
        path="a.ts"
        threads={[]}
        findings={findings}
        show={show}
        renderFinding={(f) => <div>card-{f.id}</div>}
      />
    </NextIntlClientProvider>,
  );
}

describe("CodeLine findings", () => {
  it.each([
    ["CRITICAL", "blocker"],
    ["WARNING", "warning"],
    ["SUGGESTION", "suggestion"],
  ] as const)("shows the %s label and a left bar even when cards are hidden", (sev, label) => {
    renderLine([mk(sev)], false);
    const el = screen.getByText(label);
    // protects: severity label is rendered per severity regardless of `show`
    expect(el).toBeInTheDocument();
    // protects: the row carries a 3px left bar
    expect(el.parentElement!.style.borderLeft).toContain("3px solid");
    // protects: cards stay hidden when show is off
    expect(screen.queryByText(`card-f-${sev}`)).not.toBeInTheDocument();
  });

  it("renders the card when show is on", () => {
    renderLine([mk("WARNING")], true);
    // protects: show toggles the inline card
    expect(screen.getByText("card-f-WARNING")).toBeInTheDocument();
  });

  it("has no label or bar without findings", () => {
    renderLine(undefined, true);
    // protects: plain lines are unchanged
    expect(screen.queryByText("blocker")).not.toBeInTheDocument();
    expect(screen.getByText("const x = 1").parentElement!.style.borderLeft).not.toContain("3px solid");
  });
});
