import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord, ReviewRecord } from "@devdigest/shared";
import extMessages from "../../../../../../../../../../messages/en/externalFindings.json";

const mutate = vi.fn();
let statusData: unknown;
let linksData: unknown;
vi.mock("@/lib/hooks/reviews", () => ({ useFindingAction: () => ({ mutate, isPending: false }) }));
vi.mock("@/lib/hooks/external-findings", () => ({
  useImportStatus: () => ({ data: statusData }),
  useFindingLinks: () => ({ data: linksData }),
}));
// FindingCard has its own tests; here only what the group passes to it matters.
vi.mock("../../../FindingCard", () => ({
  FindingCard: (p: { f: FindingRecord; links?: { eval_case: unknown }; onAction?: (a: string) => void }) => (
    <div data-testid="card">
      <span>{p.f.title}</span>
      {p.links?.eval_case ? <span>has-eval</span> : null}
      <button onClick={() => p.onAction?.("accept")}>accept {p.f.id}</button>
    </div>
  ),
}));

import { SourceGroup } from "./SourceGroup";

afterEach(() => {
  cleanup();
  mutate.mockReset();
  statusData = undefined;
  linksData = undefined;
});

function finding(id: string, over: Partial<FindingRecord> = {}): FindingRecord {
  return {
    id, severity: "MEDIUM", category: "external", title: `title ${id}`, file: "a.ts", start_line: 1, end_line: 1,
    rationale: "r", suggestion: null, confidence: 0.5, kind: "finding", trifecta_components: null,
    evidence: null, review_id: "r1", accepted_at: null, dismissed_at: null, source: "copilot", ...over,
  } as FindingRecord;
}
const review = (findings: FindingRecord[]) => ({ id: "r1", source: "copilot", findings }) as unknown as ReviewRecord;

function ui(props: Partial<React.ComponentProps<typeof SourceGroup>> = {}) {
  return (
    <NextIntlClientProvider locale="en" messages={{ externalFindings: extMessages }}>
      <SourceGroup source="copilot" reviews={[]} prId="p1" {...props} />
    </NextIntlClientProvider>
  );
}

describe("SourceGroup", () => {
  it("shows the source as a heading with decision counts", () => {
    const rs = [review([finding("a"), finding("b", { accepted_at: "t" }), finding("c", { dismissed_at: "t" })])];
    render(ui({ reviews: rs }));
    expect(screen.getByRole("heading", { name: /Copilot/ })).toBeInTheDocument();
    expect(screen.getByText(/1 open, 1 accepted, 1 dismissed/)).toBeInTheDocument();
    expect(screen.getAllByTestId("card")).toHaveLength(3);
  });

  it("failed import: failed text, retry button and stored cards still shown", () => {
    const onRetry = vi.fn();
    render(ui({ reviews: [review([finding("a")])], importError: "boom", onRetryImport: onRetry }));
    expect(screen.getByText("Import failed")).toBeInTheDocument();
    expect(screen.getAllByTestId("card")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("importing: shows the importing text, no retry, no empty text", () => {
    render(ui({ importPending: true, onRetryImport: vi.fn() }));
    expect(screen.getByText("Importing comments...")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(screen.queryByText(/No comments were imported/)).toBeNull();
  });

  it("empty group: nothing imported vs import failed (from stored status)", () => {
    const { unmount } = render(ui());
    expect(screen.getByText("No comments were imported from Copilot.")).toBeInTheDocument();
    unmount();
    statusData = { last_attempt_at: "2026-12-20T10:00:00Z", last_success_at: null, last_error: "x", last_result: null };
    render(ui({ onRetryImport: vi.fn() }));
    expect(screen.getByText("Import from Copilot failed.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("hides an undecided deleted-on-GitHub finding but lists a decided one", () => {
    const flags = { edited: false, outdated: false, deleted_on_github: true, body_cut: false };
    const rs = [review([finding("a", { flags }), finding("b", { flags, accepted_at: "t" })])];
    render(ui({ reviews: rs }));
    expect(screen.queryByText("title a")).toBeNull();
    expect(screen.getByText("title b")).toBeInTheDocument();
  });

  it("passes links to the card and sends accept with the PR id; counts follow the data", () => {
    linksData = { a: { eval_case: { id: "e1", owner_kind: "agent", owner_id: "x" }, skill_note: null } };
    const { rerender } = render(ui({ reviews: [review([finding("a")])] }));
    expect(screen.getByText("has-eval")).toBeInTheDocument();
    fireEvent.click(screen.getByText("accept a"));
    expect(mutate).toHaveBeenCalledWith({ findingId: "a", action: "accept", reply: undefined, prId: "p1" });
    expect(screen.getByText(/1 open, 0 accepted/)).toBeInTheDocument();
    // After the cache refresh the finding arrives accepted.
    rerender(ui({ reviews: [review([finding("a", { accepted_at: "t" })])] }));
    expect(screen.getByText(/0 open, 1 accepted/)).toBeInTheDocument();
  });

  it("says no findings match the filter when the filter removed all findings of the group", () => {
    const all = [review([finding("a")])];
    render(ui({ reviews: [review([])], unfilteredReviews: all }));
    // not the "nothing imported" text: the group has findings, the filter hides them
    expect(screen.getByText("No findings match the filter")).toBeInTheDocument();
    expect(screen.queryByText(/No comments were imported/)).toBeNull();
  });

  it("keeps the normal empty text when the group has no findings even without a filter", () => {
    render(ui({ reviews: [], unfilteredReviews: [] }));
    expect(screen.getByText(/No comments were imported from Copilot/)).toBeInTheDocument();
  });
});
