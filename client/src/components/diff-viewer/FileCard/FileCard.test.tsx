import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord, Severity } from "@devdigest/shared";
import prReview from "../../../../messages/en/prReview.json";
import shell from "../../../../messages/en/shell.json";
import type { PrFile } from "@/lib/types";
import type { DiffFindingApi } from "../findings";
import { FileCard } from "./FileCard";

afterEach(cleanup);

const PATCH = ["@@ -1,3 +1,3 @@", " keep", "-removed", "+added", " tail"].join("\n");

const FILE = { path: "a.ts", additions: 1, deletions: 1, patch: PATCH, status: "modified" } as unknown as PrFile;

function mk(id: string, severity: Severity, line: number, file = "a.ts"): FindingRecord {
  return {
    id,
    severity,
    category: "bug",
    title: id,
    file,
    start_line: line,
    end_line: line,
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

function api(findings: FindingRecord[], show = true): DiffFindingApi {
  return { findings, show, renderFinding: (f) => <div>card-{f.id}</div> };
}

function renderCard(findings?: DiffFindingApi, defaultOpen?: boolean) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview, shell }}>
      <FileCard file={FILE} findings={findings} defaultOpen={defaultOpen} />
    </NextIntlClientProvider>,
  );
}

describe("FileCard findings", () => {
  it("shows the dot only when the file has findings, without a number", () => {
    renderCard(api([mk("x", "WARNING", 2, "other.ts")]));
    // protects: findings of other files do not mark this file
    expect(screen.queryByRole("img", { name: "Has findings" })).not.toBeInTheDocument();
    cleanup();
    renderCard(api([mk("x", "WARNING", 2)]));
    // protects: dot is a plain marker, no count
    expect(screen.getByRole("img", { name: "Has findings" })).toBeEmptyDOMElement();
  });

  it("renders the card right after the anchored line and unanchored ones under the outside title", () => {
    renderCard(api([mk("anch", "CRITICAL", 2), mk("out", "WARNING", 99)]));
    const card = screen.getByText("card-anch");
    // protects: card follows the anchored line in DOM order
    expect(screen.getByText("added").compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const title = screen.getByText("Findings outside the diff");
    // protects: out-of-diff finding is listed under the outside title
    expect(title.parentElement).toContainElement(screen.getByText("card-out"));
    expect(title.parentElement).not.toContainElement(card);
  });

  it("hides cards but keeps the line label when show is false", () => {
    renderCard(api([mk("anch", "CRITICAL", 2), mk("out", "WARNING", 99)], false));
    // protects: label stays visible without cards
    expect(screen.getByText("blocker")).toBeInTheDocument();
    // protects: cards and outside block are hidden
    expect(screen.queryByText("card-anch")).not.toBeInTheDocument();
    expect(screen.queryByText("Findings outside the diff")).not.toBeInTheDocument();
  });

  it("starts collapsed with defaultOpen={false} even for a small file", () => {
    renderCard(api([mk("anch", "CRITICAL", 2)]), false);
    // protects: defaultOpen overrides the auto-expand rule
    expect(screen.queryByText("added")).not.toBeInTheDocument();
    cleanup();
    renderCard(api([mk("anch", "CRITICAL", 2)]));
    // protects: small files still auto-expand by default
    expect(screen.getByText("added")).toBeInTheDocument();
  });
});

describe("FileCard deep-link focus", () => {
  const scroll = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    scroll.mockReset();
    Element.prototype.scrollIntoView = scroll;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const BIG_PATCH = ["@@ -1,300 +1,300 @@", ...Array.from({ length: 300 }, (_, i) => ` line${i + 1}`)].join("\n");
  const BIG = { path: "big.ts", additions: 150, deletions: 150, patch: BIG_PATCH, status: "modified" } as unknown as PrFile;

  function renderFocus(file: PrFile, focusLine: { line: number | null }, defaultOpen?: boolean) {
    return render(
      <NextIntlClientProvider locale="en" messages={{ prReview, shell }}>
        <FileCard file={file} focusLine={focusLine} defaultOpen={defaultOpen} />
      </NextIntlClientProvider>,
    );
  }
  const flush = () => act(() => { vi.advanceTimersByTime(20); });

  it("opens a closed 300-line file, scrolls the row, marks 2500 ms", () => {
    const { container } = renderFocus(BIG, { line: 12 }, false);
    flush();
    // protects: focus forces the closed card open and scrolls once
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll).toHaveBeenCalledWith({ block: "center" });
    const row = () => container.querySelector('[data-new-line="12"]')!;
    expect(row().getAttribute("data-focus-target")).toBe("true");
    act(() => { vi.advanceTimersByTime(2000); });
    // protects: still marked at 2000 ms
    expect(row().getAttribute("data-focus-target")).toBe("true");
    act(() => { vi.advanceTimersByTime(600); });
    // protects: cleared after 2500 ms
    expect(row().getAttribute("data-focus-target")).toBeNull();
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("shows the outside-hunks note when the line is not rendered", () => {
    renderFocus(FILE, { line: 99 });
    flush();
    // protects: header scroll + note (AC-17)
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(screen.getByText("This line is outside the changed hunks.")).toBeInTheDocument();
  });

  it("shows the note for a patch-less file", () => {
    renderFocus({ ...FILE, patch: null } as unknown as PrFile, { line: 3 });
    flush();
    // protects: EC-18 binary / no patch
    expect(screen.getByText("This line is outside the changed hunks.")).toBeInTheDocument();
  });

  it("line null scrolls the header without a note", () => {
    renderFocus(FILE, { line: null });
    flush();
    // protects: header only, no note
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("This line is outside the changed hunks.")).not.toBeInTheDocument();
  });
});
