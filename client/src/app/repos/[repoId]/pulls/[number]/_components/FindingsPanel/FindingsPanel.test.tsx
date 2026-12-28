import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/prReview.json";

const mutate = vi.hoisted(() => vi.fn());
vi.mock("../../../../../../../lib/hooks/reviews", () => ({
  useFindingAction: () => ({ mutate, isPending: false }),
}));

import { FindingsPanel } from "./FindingsPanel";

afterEach(() => {
  cleanup();
  mutate.mockReset();
  localStorage.clear();
});

const FINDINGS: FindingRecord[] = [
  {
    id: "f1",
    severity: "CRITICAL",
    category: "security",
    title: "Hardcoded secret",
    file: "src/config.ts",
    start_line: 11,
    end_line: 11,
    rationale: "A secret is committed.",
    suggestion: null,
    confidence: 0.95,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
  },
];

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("FindingsPanel (smoke)", () => {
  it("renders the toolbar + a finding card", () => {
    renderWithIntl(<FindingsPanel findings={FINDINGS} prId="pr1" />);
    expect(screen.getByText("Hide low confidence")).toBeInTheDocument();
    expect(screen.getByText("Hardcoded secret")).toBeInTheDocument();
  });

  it("shows the empty state when nothing matches", () => {
    renderWithIntl(<FindingsPanel findings={[]} prId="pr1" />);
    expect(screen.getByText("No findings match")).toBeInTheDocument();
  });
});

const MIXED: FindingRecord[] = [
  FINDINGS[0]!,
  { ...FINDINGS[0]!, id: "f2", severity: "CRITICAL", title: "SQL injection" },
  { ...FINDINGS[0]!, id: "f3", severity: "WARNING", title: "N+1 query" },
];

const counter = (name: RegExp) => screen.getByRole("button", { name });

describe("FindingsPanel severity counters", () => {
  it("shows a counter per level that matches the findings", () => {
    renderWithIntl(<FindingsPanel findings={MIXED} prId="pr1" />);
    expect(counter(/critical/i)).toHaveTextContent("2");
    expect(counter(/warning/i)).toHaveTextContent("1");
    expect(counter(/suggestion/i)).toHaveTextContent("0");
    expect(counter(/suggestion/i)).toBeDisabled();
  });

  it("filters to one level on click and clears on a second click", () => {
    renderWithIntl(<FindingsPanel findings={MIXED} prId="pr1" />);
    fireEvent.click(counter(/warning/i));
    expect(screen.getByText("N+1 query")).toBeInTheDocument();
    expect(screen.queryByText("SQL injection")).not.toBeInTheDocument();
    expect(counter(/warning/i)).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(counter(/warning/i));
    expect(screen.getByText("SQL injection")).toBeInTheDocument();
    expect(screen.getByText("N+1 query")).toBeInTheDocument();
  });

  it("clears the filter with the Clear link", () => {
    renderWithIntl(<FindingsPanel findings={MIXED} prId="pr1" />);
    fireEvent.click(counter(/critical/i));
    expect(screen.queryByText("N+1 query")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(screen.getByText("N+1 query")).toBeInTheDocument();
  });
});

describe("FindingsPanel decided findings", () => {
  const f = (id: string, over: Partial<FindingRecord> = {}): FindingRecord => ({ ...FINDINGS[0]!, id, title: `T ${id}`, ...over });
  const decided = f("d1", { severity: "CRITICAL", accepted_at: "t" });
  const warn = f("o1", { severity: "WARNING" });
  const sugg = f("o2", { severity: "SUGGESTION" });
  const crit = f("o3", { severity: "CRITICAL" });

  it("lists open findings first by severity and folds the ones already decided", () => {
    renderWithIntl(<FindingsPanel findings={[decided, sugg, warn, crit]} prId="pr1" />);
    // expected: critical, warning, suggestion; the decided critical is not in the list
    const titles = screen.getAllByText(/^T o\d$/).map((e) => e.textContent);
    // expected: open findings by severity
    expect(titles).toEqual(["T o3", "T o1", "T o2"]);
    // expected: the decided finding is not in the list
    expect(screen.queryByText("T d1")).toBeNull();
    // expected: the fold shows the count; the severity counters still count the folded finding
    expect(screen.getByRole("button", { name: /Decided \(1\)/ })).toBeInTheDocument();
    // expected: the critical counter still counts the folded finding
    expect(counter(/critical/i)).toHaveTextContent("2");
  });

  it("keeps a finding decided during the visit where it is", () => {
    const { rerender } = renderWithIntl(<FindingsPanel findings={[warn, sugg]} prId="pr1" />);
    const ui = (list: FindingRecord[]) => (
      <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
        <FindingsPanel findings={list} prId="pr1" />
      </NextIntlClientProvider>
    );
    rerender(ui([{ ...warn, accepted_at: "t" }, sugg]));
    // expected: the accepted card is still in the list, nothing moved into a fold
    expect(screen.getByText("T o1")).toBeInTheDocument();
    // expected: no fold appears
    expect(screen.queryByRole("button", { name: /Decided/ })).toBeNull();
  });

  it("shows no fold while a decision filter is active (foldDecided off)", () => {
    renderWithIntl(<FindingsPanel findings={[decided]} prId="pr1" foldDecided={false} />);
    // expected: the decided finding is a normal card
    expect(screen.getByText("T d1")).toBeInTheDocument();
    // expected: no fold appears
    expect(screen.queryByRole("button", { name: /Decided/ })).toBeNull();
  });

  it("says every finding has a decision, not the no-match box, when all are folded", () => {
    renderWithIntl(<FindingsPanel findings={[decided]} prId="pr1" />);
    // expected: the one-line note above the fold
    expect(screen.getByText("Every finding here has a decision")).toBeInTheDocument();
    // expected: not the no-match box
    expect(screen.queryByText("No findings match")).toBeNull();
  });

  it("a and d never reach a folded finding", () => {
    renderWithIntl(<FindingsPanel findings={[decided, warn]} prId="pr1" />);
    fireEvent.keyDown(window, { key: "a" });
    // expected: the shortcut decides the visible open finding, not the folded critical one
    expect(mutate).toHaveBeenCalledTimes(1);
    // expected: the open finding is the one accepted
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ findingId: "o1", action: "accept" }));
    cleanup();
    mutate.mockReset();
    renderWithIntl(<FindingsPanel findings={[decided]} prId="pr1" />);
    fireEvent.keyDown(window, { key: "d" });
    // expected: with everything folded no shortcut decides anything
    expect(mutate).not.toHaveBeenCalled();
  });

  it("does not claim every finding is decided when open findings are only hidden by a severity counter", () => {
    renderWithIntl(<FindingsPanel findings={[decided, warn]} prId="pr1" />);
    fireEvent.click(counter(/critical/i));
    // expected: the critical counter shows only the folded finding, so the no-match box shows, not the decision line
    expect(screen.queryByText("Every finding here has a decision")).toBeNull();
    // expected: the no-match box shows
    expect(screen.getByText("No findings match")).toBeInTheDocument();
    // expected: the fold is still below it
    expect(screen.getByRole("button", { name: /Decided \(1\)/ })).toBeInTheDocument();
  });

  it("does not claim every finding is decided when an open finding is only hidden by low confidence", () => {
    renderWithIntl(<FindingsPanel findings={[decided, f("lo", { confidence: 0.1 })]} prId="pr1" />);
    fireEvent.click(screen.getByRole("switch"));
    // expected: the open low-confidence finding is hidden by the toggle, so the no-match box shows
    expect(screen.queryByText("Every finding here has a decision")).toBeNull();
    // expected: the no-match box shows
    expect(screen.getByText("No findings match")).toBeInTheDocument();
  });

  it("j on an empty visible list keeps focus at 0, so a finding that arrives later can be decided", () => {
    const view = (list: FindingRecord[]) => (
      <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
        <FindingsPanel findings={list} prId="pr1" />
      </NextIntlClientProvider>
    );
    const { rerender } = render(view([decided]));
    fireEvent.keyDown(window, { key: "j" });
    rerender(view([decided, warn]));
    fireEvent.keyDown(window, { key: "a" });
    // expected: focus stayed at 0 (not -1), so the new open finding is the one accepted
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ findingId: "o1", action: "accept" }));
  });
});
