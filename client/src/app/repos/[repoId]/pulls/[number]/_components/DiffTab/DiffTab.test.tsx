import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { FindingRecord, PrFile, ReviewRecord, SmartDiff } from "@devdigest/shared";
import prReview from "../../../../../../../../messages/en/prReview.json";
import externalFindings from "../../../../../../../../messages/en/externalFindings.json";
import shell from "../../../../../../../../messages/en/shell.json";

const state = {
  reviews: undefined as ReviewRecord[] | undefined,
  smart: undefined as SmartDiff | undefined,
};
const mutate = vi.fn();

vi.mock("@/lib/hooks/reviews", () => ({
  usePrComments: () => ({ data: [] }),
  useCreatePrComment: () => ({ isPending: false, mutateAsync: vi.fn() }),
  usePrReviews: () => ({ data: state.reviews }),
  usePrActiveRuns: () => ({ data: [] }),
  useFindingAction: () => ({ mutate, isPending: false }),
  useRefreshReviewsOnRunsFinished: () => {},
}));
vi.mock("@/lib/hooks/smart-diff", () => ({
  useSmartDiff: () => ({ data: state.smart, isError: false }),
}));
vi.mock("@/lib/toast", () => ({ notify: { error: vi.fn() } }));

import { DiffTab } from "./DiffTab";

const patch = (body: string) => `@@ -1,3 +1,3 @@\n keep\n-removed\n+${body}\n tail`;
const file = (path: string, body: string): PrFile =>
  ({ path, additions: 1, deletions: 1, patch: patch(body), status: "modified" }) as unknown as PrFile;

// GitHub order, deliberately different from the role order.
const FILES = [
  file("README.md", "docs-body"),
  file("pnpm-lock.yaml", "lock-body"),
  file("src/a.ts", "core-a-body"),
  file("src/a.test.ts", "test-body"),
  file("src/b.ts", "core-b-body"),
  file("src/index.ts", "wiring-body"),
];

const sf = (path: string, finding_lines: number[] = []) => ({ path, additions: 1, deletions: 1, finding_lines });
const SMART: SmartDiff = {
  groups: [
    { role: "core", files: [sf("src/a.ts", [2]), sf("src/b.ts", [2])] },
    { role: "tests", files: [sf("src/a.test.ts")] },
    { role: "wiring", files: [sf("src/index.ts")] },
    { role: "docs", files: [sf("README.md")] },
    { role: "boilerplate", files: [sf("pnpm-lock.yaml")] },
  ],
  split_suggestion: { too_big: false, total_lines: 12, proposed_splits: [] },
};

const finding = (id: string, path: string): FindingRecord =>
  ({
    id,
    severity: "CRITICAL",
    category: "bug",
    title: `Title ${id}`,
    file: path,
    start_line: 2,
    end_line: 2,
    rationale: `Rationale ${id}`,
    suggestion: null,
    confidence: 0.9,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
  }) as FindingRecord;

const REVIEW = {
  id: "r1",
  pr_id: "p1",
  agent_id: "ag",
  run_id: null,
  kind: "review",
  verdict: null,
  summary: null,
  score: null,
  model: null,
  created_at: "2026-01-01T00:00:00Z",
  findings: [finding("fa", "src/a.ts"), finding("fb", "src/b.ts")],
} as unknown as ReviewRecord;

function renderTab() {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ prReview, shell, externalFindings }}>
        <DiffTab prId="p1" filesCount={FILES.length} files={FILES} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const PATHS = FILES.map((f) => f.path);
const renderedPaths = () =>
  screen
    .queryAllByText((c, el) => !!el && el.classList.contains("mono") && PATHS.includes(c))
    .map((el) => el.textContent);

beforeEach(() => {
  state.reviews = [REVIEW];
  state.smart = SMART;
  mutate.mockReset();
});
afterEach(cleanup);

describe("DiffTab grouped view", () => {
  it("renders 5 groups in role order with labels and file counts", () => {
    renderTab();
    const headers = screen.getAllByTestId("smart-diff-group-header");
    // protects: fixed order core -> tests -> wiring -> docs -> boilerplate (not the GitHub order)
    expect(headers.map((h) => h.textContent)).toEqual([
      expect.stringContaining("Core"),
      expect.stringContaining("Tests"),
      expect.stringContaining("Wiring"),
      expect.stringContaining("Docs"),
      expect.stringContaining("Boilerplate"),
    ]);
    // protects: each header carries its file count
    expect(within(headers[0]!).getByText("2 files")).toBeInTheDocument();
    expect(within(headers[4]!).getByText("1 file")).toBeInTheDocument();
    // protects: lock file lives under Boilerplate
    const boiler = screen.getByTestId("smart-diff-group-boilerplate");
    expect(within(boiler).getByText("pnpm-lock.yaml")).toBeInTheDocument();
  });

  it("starts docs and boilerplate collapsed, core/tests/wiring open", () => {
    renderTab();
    // protects: low-value groups are collapsed on open (collapsed content is not rendered)
    expect(screen.queryByText("lock-body")).toBeNull();
    expect(screen.queryByText("docs-body")).toBeNull();
    // protects: review-relevant groups are expanded
    expect(screen.getByText("core-a-body")).toBeInTheDocument();
    expect(screen.getByText("test-body")).toBeInTheDocument();
    expect(screen.getByText("wiring-body")).toBeInTheDocument();
    // protects: a collapsed file can be opened by clicking its header
    fireEvent.click(screen.getByText("pnpm-lock.yaml"));
    expect(screen.getByText("lock-body")).toBeInTheDocument();
  });

  it("shows the count of files with findings in the group header", () => {
    renderTab();
    // protects: counter = files with findings (2 files, 1 finding each)
    expect(
      within(screen.getByTestId("smart-diff-group-core")).getByTitle("2 files with findings"),
    ).toHaveTextContent("2");
    // protects: groups without findings show no counter
    expect(
      within(screen.getByTestId("smart-diff-group-tests")).queryByTitle(/files with findings/),
    ).toBeNull();
    // protects: no "not reviewed" hint once a review exists
    expect(screen.queryByText(/Review not run yet/)).toBeNull();
  });

  it("shows the not-reviewed hint and no counters when there are no reviews", () => {
    state.reviews = [];
    renderTab();
    // protects: empty state instead of zero counters
    expect(screen.getByText(/Review not run yet/)).toBeInTheDocument();
    expect(screen.queryByTitle(/files with findings/)).toBeNull();
    // protects: grouping works before the first review
    expect(screen.getAllByTestId("smart-diff-group-header")).toHaveLength(5);
  });

  it("toggles Original order (flat GitHub order) and back to groups", () => {
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    // protects: no group headers in original order
    expect(screen.queryAllByTestId("smart-diff-group-header")).toHaveLength(0);
    // protects: files follow pr.files (GitHub) order
    expect(renderedPaths()).toEqual(PATHS);
    fireEvent.click(screen.getByRole("button", { name: "Group by role" }));
    // protects: toggling back restores the grouped layout
    expect(screen.getAllByTestId("smart-diff-group-header")).toHaveLength(5);
    expect(renderedPaths()[0]).toBe("src/a.ts");
  });

  it("falls back to the flat order when the smart diff misses a file", () => {
    state.smart = {
      ...SMART,
      groups: SMART.groups.map((g) => ({ ...g, files: g.files.filter((f) => f.path !== "src/b.ts") })),
    };
    renderTab();
    // protects: path mismatch must not hide files
    expect(screen.queryAllByTestId("smart-diff-group-header")).toHaveLength(0);
    expect(screen.getByText("src/b.ts")).toBeInTheDocument();
  });
});

describe("DiffTab findings", () => {
  it("shows inline cards by default and hides them with the shared toggle", () => {
    renderTab();
    // protects: toggle starts ON, so findings are visible without a click
    expect(screen.getByText("Title fa")).toBeInTheDocument();
    expect(screen.getByText("Title fb")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide comments (2)" }));
    // protects: toggling off hides the finding cards
    expect(screen.queryByText("Title fa")).toBeNull();
    expect(screen.queryByText("Title fb")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show comments (2)" }));
    // protects: toggling on restores them
    expect(screen.getByText("Title fa")).toBeInTheDocument();
  });

  it("Accept and Dismiss call useFindingAction with the finding id and prId", () => {
    renderTab();
    const accepts = screen.getAllByRole("button", { name: "Accept" });
    fireEvent.click(accepts[0]!);
    // protects: Accept is wired to the mutation with prId for cache invalidation
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({ findingId: "fa", action: "accept", prId: "p1" }),
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Dismiss" })[0]!);
    // protects: Dismiss uses the dismiss action
    expect(mutate).toHaveBeenLastCalledWith(
      expect.objectContaining({ findingId: "fa", action: "dismiss", prId: "p1" }),
    );
  });
});

describe("DiffTab deep-link focus", () => {
  const scroll = vi.fn();
  beforeEach(() => {
    scroll.mockReset();
    Element.prototype.scrollIntoView = scroll;
  });

  function tree(focus: { file: string; line: number | null }, qc: QueryClient) {
    return (
      <QueryClientProvider client={qc}>
        <NextIntlClientProvider locale="en" messages={{ prReview, shell, externalFindings }}>
          <DiffTab prId="p1" filesCount={FILES.length} files={FILES} focus={focus} />
        </NextIntlClientProvider>
      </QueryClientProvider>
    );
  }
  const wait = () => act(() => new Promise<void>((r) => setTimeout(r, 50)));

  it("holds the scroll while smart-diff loads, then opens the collapsed group file once", async () => {
    state.smart = undefined;
    const qc = new QueryClient();
    const focus = { file: "pnpm-lock.yaml", line: 2 };
    const view = render(tree(focus, qc));
    await wait();
    // protects: no scroll before smart-diff is known
    expect(scroll).not.toHaveBeenCalled();
    state.smart = SMART;
    view.rerender(tree(focus, qc));
    await wait();
    // protects: file in the collapsed boilerplate group is rendered, open, scrolled once
    expect(screen.getByText("lock-body")).toBeInTheDocument();
    expect(scroll).toHaveBeenCalledTimes(1);
    // protects: a docs-group file without focus stays collapsed
    expect(screen.queryByText("docs-body")).toBeNull();
  });

  it("resolves ./src/a.ts to src/a.ts", async () => {
    render(tree({ file: "./src/a.ts", line: 2 }, new QueryClient()));
    await wait();
    // protects: leading ./ is normalized to the actual diff path
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-focus-target="true"]')).not.toBeNull();
  });
});
