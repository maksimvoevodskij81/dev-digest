import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { CiRunDetail } from "@devdigest/shared/contracts/ci-export";
import messages from "../../../../../messages/en/ci.json";

const h = vi.hoisted(() => ({
  runs: {} as Record<string, unknown>,
  refresh: {} as Record<string, unknown>,
  useCiRuns: vi.fn(),
  refreshMutate: vi.fn(),
}));

vi.mock("../../../../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../../../lib/hooks/core", () => ({
  useRepos: () => ({ data: [{ id: "repo-1", full_name: "a/b" }] }),
}));
vi.mock("../../../../lib/hooks/agents", () => ({
  useAgents: () => ({ data: [{ id: "ag-1", name: "Reviewer" }] }),
}));
vi.mock("../../../../lib/hooks/ci", () => ({
  useCiRuns: (f: unknown) => (h.useCiRuns(f), h.runs),
  useRefreshCiRuns: () => h.refresh,
}));

import { CiRunsView } from "./CiRunsView";

const RUN: CiRunDetail = {
  id: "r1", ci_installation_id: null, pr_number: 12, ran_at: null, status: "succeeded",
  findings_count: 3, cost_usd: null, github_url: "https://github.com/a/b/actions/runs/1",
  source: null, agent: "Reviewer", duration_s: 65, repo: "a/b",
  commit_sha: "0123456789abcdef", verdict: "approve", agent_run_id: null, agent_id: "ag-1",
  manifest_version: "v3", model: "gpt-x", pr_id: "pr-1", run_attempt: 1,
};

const base = { isLoading: false, isError: false, data: { items: [RUN] }, refetch: vi.fn(), hasNextPage: false };

function setup() {
  render(
    <NextIntlClientProvider locale="en" messages={{ ci: messages }}>
      <CiRunsView />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  h.runs = { ...base };
  h.refresh = { mutate: h.refreshMutate, isPending: false, isError: false, data: undefined };
  h.useCiRuns.mockReset();
  h.refreshMutate.mockReset();
});
afterEach(cleanup);

describe("CiRunsView", () => {
  it("shows a loading skeleton", () => {
    h.runs = { ...base, isLoading: true, data: undefined };
    setup();
    expect(screen.getByLabelText("Loading CI runs…")).toBeInTheDocument();
  });

  it("empty: title and link to the wizard of the first agent", () => {
    h.runs = { ...base, data: { items: [] } };
    setup();
    expect(screen.getByText("No CI runs yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Export an agent to CI" })).toHaveAttribute("href", "/agents/ag-1?tab=ci&wizard=1");
  });

  it("error shows retry, even when old data is present", () => {
    h.runs = { ...base, isError: true };
    setup();
    expect(screen.getByText("Could not load CI runs.")).toBeInTheDocument();
    expect(screen.getByText("approve")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(base.refetch).toHaveBeenCalled();
  });

  it("filters are passed to the hook; filtered-empty has no 'yet' text or wizard link", () => {
    setup();
    const repoSel = screen.getByRole("combobox", { name: "Filter by repository" });
    const agentSel = screen.getByRole("combobox", { name: "Filter by agent" });
    fireEvent.change(repoSel!, { target: { value: "a/b" } });
    fireEvent.change(agentSel!, { target: { value: "ag-1" } });
    expect(h.useCiRuns).toHaveBeenLastCalledWith({ repo: "a/b", agent_id: "ag-1" });
    h.runs = { ...base, data: { items: [] } };
    cleanup();
    setup();
    fireEvent.change(screen.getAllByRole("combobox")[0]!, { target: { value: "a/b" } });
    expect(screen.getByText("No runs match these filters.")).toBeInTheDocument();
    expect(screen.queryByText("No CI runs yet")).toBeNull();
    expect(screen.queryByRole("link", { name: "Export an agent to CI" })).toBeNull();
  });

  it("Refresh calls the mutation and lists rejected runs", () => {
    h.refresh = { ...h.refresh, data: { ingested: 1, duplicates: 0, rejected: [{ run_id: 9, code: 422, reason: "bad artifact" }] } };
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(h.refreshMutate).toHaveBeenCalled();
    expect(screen.getByText("Run 9: bad artifact")).toBeInTheDocument();
  });

  it("shows why Refresh failed", () => {
    h.refresh = { ...h.refresh, isError: true, error: new Error("GITHUB_TOKEN is not configured") };
    setup();
    expect(screen.getByRole("alert")).toHaveTextContent("GITHUB_TOKEN is not configured");
  });

  it("links to GitHub when the studio does not know the PR", () => {
    h.runs = { ...base, data: { items: [{ ...RUN, pr_id: null }] } };
    setup();
    fireEvent.click(screen.getByRole("button", { name: /a\/b #12/ }));
    expect(screen.getByRole("link", { name: "Open pull request" })).toHaveAttribute("href", "https://github.com/a/b/pull/12");
  });

  it("drawer shows version, model, PR link, and closes", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /a\/b #12/ }));
    expect(screen.getByText("v3")).toBeInTheDocument();
    expect(screen.getByText("gpt-x")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open pull request" })).toHaveAttribute("href", "/repos/repo-1/pulls/12");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
