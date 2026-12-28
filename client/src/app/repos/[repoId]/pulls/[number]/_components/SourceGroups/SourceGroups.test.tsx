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
// The network boundary of the groups block: the hook that reads the groups.
const groupsQuery = vi.hoisted(() => ({ value: { data: { groups: [] } } as { data?: unknown; isError?: boolean } }));
vi.mock("@/lib/hooks/multi-agent", () => ({ usePullFindingGroups: () => groupsQuery.value }));
const importStatus = vi.hoisted(() => ({ value: undefined as unknown, state: {} as { isPending?: boolean; isError?: boolean } }));
vi.mock("@/lib/hooks/external-findings", () => ({
  useImportStatus: () => ({ data: importStatus.value, isPending: false, isError: false, ...importStatus.state }),
}));
vi.mock("./_components/SourceGroup", () => ({
  SourceGroup: (p: { source: string; reviews: ReviewRecord[]; onRetryImport?: () => void }) => (
    <section data-testid={`group-${p.source}`}>
      <h3>{p.source}</h3>
      <span>{`${p.source}:${p.reviews.flatMap((r) => r.findings).length}`}</span>
    </section>
  ),
}));

import { SourceGroups } from "./SourceGroups";

afterEach(() => {
  cleanup();
  groupsQuery.value = { data: { groups: [] } };
  importStatus.value = undefined;
  importStatus.state = {};
  localStorage.clear();
});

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

  it("names copilot, aikido and human in ONE line when they have no comments", () => {
    importStatus.value = { last_attempt_at: null, last_success_at: "2026-12-20T10:00:00Z", last_error: null, last_result: null };
    render(ui({ reviews: [rev("agent1", null, [f("a1")])] }));
    // expected: no block per empty source, one line with the names and the last import time
    expect(screen.queryByTestId("group-copilot")).toBeNull();
    // expected: the line names the three sources and the last import time
    expect(screen.getByText(/^No comments from Copilot, Aikido, People\. Imported /)).toBeInTheDocument();
  });

  it("keeps a block for a source with comments, and a block for every source after a failed import", () => {
    render(ui({ reviews: [rev("cop1", "copilot", [f("c1")])] }));
    // expected: copilot has its block, the two empty sources share the line
    expect(screen.getByTestId("group-copilot")).toBeInTheDocument();
    // expected: the two empty sources share the line
    expect(screen.getByText("No comments from Aikido, People.")).toBeInTheDocument();
    cleanup();
    importStatus.value = { last_attempt_at: "2026-12-20T10:00:00Z", last_success_at: null, last_error: "boom", last_result: null };
    render(ui({ reviews: [rev("cop1", "copilot", [f("c1")])] }));
    // expected: a failed import keeps every source in its own block, so Retry stays reachable
    for (const src of ["copilot", "aikido", "human"]) expect(screen.getByTestId(`group-${src}`)).toBeInTheDocument();
    // expected: no line after a failed import
    expect(screen.queryByText(/^No comments from/)).toBeNull();
  });

  it("does not claim 'No comments' while an import runs, the status loads or its request failed", () => {
    const one = [rev("cop1", "copilot", [f("c1")])];
    const { rerender } = render(ui({ reviews: one, importPending: true }));
    // expected: an import started elsewhere (page open) is running, so the empty sources keep their blocks
    expect(screen.queryByText(/^No comments from/)).toBeNull();
    // expected: empty sources keep their blocks
    expect(screen.getByTestId("group-aikido")).toBeInTheDocument();
    importStatus.state = { isPending: true };
    rerender(ui({ reviews: one }));
    // expected: the first status read is not done, so no claim yet
    expect(screen.queryByText(/^No comments from/)).toBeNull();
    importStatus.state = { isError: true };
    rerender(ui({ reviews: one }));
    // expected: a failed status request is not "no comments" either
    expect(screen.queryByText(/^No comments from/)).toBeNull();
  });

  it("does not name a source hidden by the source filter", () => {
    render(ui({ reviews: [rev("cop1", "copilot", [f("c1")])] }));
    fireEvent.click(within(screen.getByRole("group", { name: "Filter findings" })).getByRole("button", { name: "Aikido" }));
    // expected: only Aikido is visible, so the line names only Aikido
    expect(screen.getByText("No comments from Aikido.")).toBeInTheDocument();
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

  describe("found by more than one reviewer", () => {
    const grouped = [
      { ...rev("agent1", null, [f("g1", { title: "Token logged", rationale: "r1", severity: "WARNING", file: "a.ts", start_line: 1, end_line: 2 })]), kind: "review" } as ReviewRecord,
      rev("cop1", "copilot", [
        f("g2", { title: "Check", rationale: "r2", severity: "WARNING", file: "a.ts", start_line: 1, end_line: 2, source: "copilot", author: "bot" }),
      ]),
    ];
    const group = { key: "k", file: "a.ts", start_line: 1, end_line: 2, finding_ids: ["g1", "g2"], reporters: [] };

    it("the Copilot source filter removes the block", () => {
      groupsQuery.value = { data: { groups: [group] } };
      render(ui({ reviews: grouped }));
      // the block is shown while both reporters are on the page
      expect(screen.getByRole("region", { name: "Found by more than one reviewer" })).toBeInTheDocument();
      const bar = screen.getByRole("group", { name: "Filter findings" });
      fireEvent.click(within(bar).getByRole("button", { name: "Copilot" }));
      // only one reporter is left, so the group goes
      expect(screen.queryByRole("region", { name: "Found by more than one reviewer" })).toBeNull();
    });

    it("a failed request shows one alert and keeps the cards", () => {
      groupsQuery.value = { isError: true };
      render(ui({ reviews: grouped }));
      // the small error line of the block
      expect(screen.getByRole("alert")).toHaveTextContent("could not be loaded");
      // the agent run and the source group are still there
      expect(screen.getAllByTestId("run")).toHaveLength(1);
      expect(screen.getByTestId("group-copilot")).toBeInTheDocument();
    });
  });
});
