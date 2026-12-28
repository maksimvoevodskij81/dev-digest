import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReviewRecord } from "@devdigest/shared";
import extMessages from "../../../../../../../../messages/en/externalFindings.json";

// The real group and accordion have their own tests; here only what SourceGroups passes down matters.
vi.mock("../ReviewRunAccordion", () => ({
  ReviewRunAccordion: (p: { review: ReviewRecord }) => (
    <div data-testid="run">{`run ${p.review.id} findings ${p.review.findings.length}`}</div>
  ),
}));
vi.mock("./_components/FindingGroupsBlock", () => ({ FindingGroupsBlock: () => null }));
vi.mock("./_components/SourceGroup", () => ({
  SourceGroup: (p: { source: string; reviews: ReviewRecord[]; onRetryImport?: () => void }) => (
    <section data-testid={`group-${p.source}`}>
      <h3>{p.source}</h3>
      <span>{`${p.source}:${p.reviews.flatMap((r) => r.findings).length}`}</span>
    </section>
  ),
}));

import { SourceGroups } from "./SourceGroups";

afterEach(cleanup);

const f = (id: string, over: Record<string, unknown> = {}) => ({ id, accepted_at: null, dismissed_at: null, ...over });
const rev = (id: string, source: string | null, findings: unknown[]) =>
  ({ id, source, findings, run_id: source ? null : id }) as unknown as ReviewRecord;

const reviews = [
  rev("agent1", null, [f("a1"), f("a2", { accepted_at: "t" })]),
  rev("cop1", "copilot", [f("c1"), f("c2", { dismissed_at: "t" })]),
  rev("aik1", "aikido", [f("k1")]),
  rev("hum1", "human", [f("h1")]),
];

function ui(props: Partial<React.ComponentProps<typeof SourceGroups>> = {}) {
  return (
    <NextIntlClientProvider locale="en" messages={{ externalFindings: extMessages }}>
      <SourceGroups reviews={reviews} prId="p1" {...props} />
    </NextIntlClientProvider>
  );
}

describe("SourceGroups", () => {
  it("renders agent runs and one group per source with its own findings", () => {
    render(ui());
    expect(screen.getByRole("heading", { name: /DevDigest agents/ })).toBeInTheDocument();
    expect(screen.getAllByTestId("run")).toHaveLength(1);
    // Counts per source never mix (AC-62).
    expect(screen.getByText("copilot:2")).toBeInTheDocument();
    expect(screen.getByText("aikido:1")).toBeInTheDocument();
    expect(screen.getByText("human:1")).toBeInTheDocument();
  });

  it("always renders copilot, aikido and human, even with no comments", () => {
    render(ui({ reviews: [rev("agent1", null, [f("a1")])] }));
    for (const src of ["copilot", "aikido", "human"]) expect(screen.getByTestId(`group-${src}`)).toBeInTheDocument();
  });

  it("source filter copilot hides agent runs and other groups", () => {
    render(ui());
    const bar = screen.getByRole("group", { name: "Filter findings" });
    fireEvent.click(within(bar).getByRole("button", { name: "Copilot" }));
    expect(screen.queryByTestId("run")).toBeNull();
    expect(screen.queryByTestId("group-aikido")).toBeNull();
    expect(screen.getByTestId("group-copilot")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copilot" })).toHaveAttribute("aria-pressed", "true");
  });

  it("decision filter open hides decided cards and updates counts", () => {
    render(ui());
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    // copilot had c1 open and c2 dismissed -> one left.
    expect(screen.getByText("copilot:1")).toBeInTheDocument();
    expect(screen.getByText("run agent1 findings 1")).toBeInTheDocument();
  });

  it("the import button calls onImport once and is disabled while pending", () => {
    const onImport = vi.fn();
    const { rerender } = render(ui({ onImport }));
    fireEvent.click(screen.getByRole("button", { name: "Import comments" }));
    expect(onImport).toHaveBeenCalledTimes(1);
    rerender(ui({ onImport, importPending: true }));
    expect(screen.getByRole("button", { name: /Import comments/ })).toBeDisabled();
  });

  it("filter controls are buttons reachable by Tab", () => {
    render(ui());
    for (const b of screen.getAllByRole("button", { name: /^(All|Open|Accepted|Dismissed|Copilot)$/ })) {
      expect(b.tabIndex).toBeGreaterThanOrEqual(0);
    }
  });
});
