import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { RunSummary } from "@devdigest/shared";
import ext from "../../../../../../../../messages/en/externalFindings.json";
import pr from "../../../../../../../../messages/en/prReview.json";

vi.mock("@/lib/hooks/external-findings", () => ({ useImportComments: () => ({ mutate: vi.fn(), isPending: false, isError: false }) }));
vi.mock("../RunStatus", () => ({ RunStatus: () => <div>run-status</div> }));
vi.mock("../Discussion", () => ({ Discussion: () => <div data-testid="block">discussion</div> }));
vi.mock("../SourceGroups", () => ({
  SourceGroups: (p: { targetRunId: string | null; importPending?: boolean }) => (
    <div data-testid="block">{`findings target=${p.targetRunId} importing=${!!p.importPending}`}</div>
  ),
}));
vi.mock("@/components/work-profile-badge", () => ({ WorkProfileBadge: () => null }));

import { FindingsTab } from "./FindingsTab";
import { failedLatestRuns } from "./helpers";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const run = (id: string, agent: string, status: string, ran_at: string, error: string | null = null) =>
  ({ run_id: id, agent_id: agent, agent_name: agent, provider: "p", model: "m", status, error, ran_at }) as unknown as RunSummary;

function show(prRuns: RunSummary[], over: Record<string, unknown> = {}, qc = new QueryClient()) {
  const onOpenTrace = vi.fn();
  render(
    <QueryClientProvider client={qc}>
    <NextIntlClientProvider locale="en" messages={{ externalFindings: ext, prReview: pr }}>
      <FindingsTab
        prId="p1"
        liveRunIds={[]}
        reviewRunning={false}
        lethalTrifecta={[]}
        runs={[]}
        prRuns={prRuns}
        prCommits={[]}
        cancelMutation={{ isPending: false, mutate: vi.fn() } as never}
        onOpenTrace={onOpenTrace}
        onDelete={vi.fn()}
        onRunDone={vi.fn()}
        {...over}
      />
    </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { onOpenTrace };
}

describe("failedLatestRuns", () => {
  it("keeps only agents whose newest run failed", () => {
    const runs = [
      run("1", "a", "failed", "2026-12-20T10:00:00Z"),
      run("2", "a", "done", "2026-12-20T11:00:00Z"),
      run("3", "b", "failed", "2026-12-20T09:00:00Z"),
    ];
    // expected: a recovered, so only b is left
    expect(failedLatestRuns(runs).map((r) => r.run_id)).toEqual(["3"]);
  });
});

describe("FindingsTab", () => {
  it("orders the tab: alert, comments on GitHub, findings, timeline", () => {
    show([run("1", "sec", "failed", "2026-12-20T10:00:00Z", "boom")]);
    const alert = screen.getByRole("alert");
    const [comments, findings] = screen.getAllByTestId("block");
    const timeline = screen.getByRole("button", { name: /^Timeline:/ });
    const before = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    // expected: each block comes before the next one
    expect(before(alert, comments!)).toBe(true);
    // expected: comments come before findings
    expect(before(comments!, findings!)).toBe(true);
    // expected: findings come before the timeline
    expect(before(findings!, timeline)).toBe(true);
  });

  it("shows the alert with the error and opens the run trace", () => {
    const { onOpenTrace } = show([run("1", "sec", "failed", "2026-12-20T10:00:00Z", "model refused the request")]);
    const alert = screen.getByRole("alert");
    // expected: agent name, the error with its full text in title, and the trace button
    expect(alert).toHaveTextContent("sec failed");
    // expected: the error shows, full text in title
    expect(within(alert).getByText("model refused the request")).toHaveAttribute("title", "model refused the request");
    fireEvent.click(within(alert).getByRole("button", { name: "Open run trace" }));
    // expected: the trace of the failed run opens
    expect(onOpenTrace).toHaveBeenCalledWith("1");
  });

  it("shows no alert when a newer run of the same agent is done", () => {
    show([run("1", "sec", "failed", "2026-12-20T10:00:00Z", "boom"), run("2", "sec", "done", "2026-12-20T11:00:00Z")]);
    // expected: no alert
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("names only the failed agent when two agents ran", () => {
    show([run("1", "sec", "failed", "2026-12-20T10:00:00Z", "boom"), run("2", "style", "done", "2026-12-20T10:05:00Z")]);
    // expected: one alert, for sec
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    // expected: only sec is named
    expect(screen.getByRole("alert")).toHaveTextContent("sec failed");
  });

  it("folds the timeline with a count summary and remembers it open", () => {
    const runs = [run("1", "sec", "failed", "2026-12-20T10:00:00Z", "boom"), run("2", "sec", "done", "2026-12-20T11:00:00Z")];
    const commits = [{ sha: "abcdef1234", message: "fix", author: "a", committed_at: "2026-12-20T09:00:00Z" }];
    show(runs, { prCommits: commits });
    const b = screen.getByRole("button", { name: "Timeline: 2 runs, 1 failed, 1 commit" });
    // expected: folded by default, run rows not rendered
    expect(b).toHaveAttribute("aria-expanded", "false");
    // expected: commit row not rendered while folded
    expect(screen.queryByText("abcdef1")).toBeNull();
    fireEvent.click(b);
    // expected: commit row shows once opened
    expect(screen.getByText("abcdef1")).toBeInTheDocument();
    cleanup();
    show(runs, { prCommits: commits });
    // expected: open after a remount
    expect(screen.getByRole("button", { name: /^Timeline:/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("leaves out zero parts of the timeline summary", () => {
    show([run("1", "sec", "done", "2026-12-20T11:00:00Z")]);
    // expected: no "failed" and no "commits"
    expect(screen.getByRole("button", { name: "Timeline: 1 run" })).toBeInTheDocument();
  });

  it("clicking an agent name in the timeline still targets that run", () => {
    show([run("r7", "style", "done", "2026-12-20T11:00:00Z")]);
    fireEvent.click(screen.getByRole("button", { name: /^Timeline:/ }));
    fireEvent.click(screen.getByRole("button", { name: "style" }));
    // expected: the findings list gets that run as its target
    expect(screen.getByText("findings target=r7 importing=false")).toBeInTheDocument();
  });

  it("tells the findings list about an import started elsewhere (page open)", () => {
    const qc = new QueryClient();
    void qc.getMutationCache().build(qc, { mutationKey: ["import-comments", "p1"], mutationFn: () => new Promise(() => {}) }).execute(undefined);
    show([], {}, qc);
    // expected: the list is told an import is running, though FindingsTab did not start it
    expect(screen.getByText(/importing=true/)).toBeInTheDocument();
  });
});
