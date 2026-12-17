import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent } from "@devdigest/shared";
import ci from "../../../../../../../../messages/en/ci.json";
import agents from "../../../../../../../../messages/en/agents.json";

const h = vi.hoisted(() => ({
  installs: {} as Record<string, unknown>,
  runs: {} as Record<string, unknown>,
  update: vi.fn(),
  replace: vi.fn(),
  query: "",
  wizardProps: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: h.replace }),
  useSearchParams: () => new URLSearchParams(h.query),
}));
vi.mock("@/lib/hooks/ci", () => ({
  useCiInstallations: () => h.installs,
  useCiRuns: () => h.runs,
}));
vi.mock("@/lib/hooks/agents", () => ({
  useUpdateAgent: () => ({ mutate: h.update, isPending: false, isError: false }),
}));
vi.mock("@/lib/hooks/core", () => ({ useRepos: () => ({ data: [{ id: "repo-1", full_name: "acme/api" }] }) }));
vi.mock("./_components/ExportWizard", () => ({
  ExportWizard: (p: { onClose: () => void; initialStep?: number }) => {
    h.wizardProps(p);
    return (
      <div>
        wizard-open step {p.initialStep}
        <button onClick={p.onClose}>close-wizard</button>
      </div>
    );
  },
}));

import { CiTab } from "./CiTab";

const AGENT = { id: "ag1", name: "Rev", ci_fail_on: "critical" } as Agent;
const INST = {
  id: "i1", agent_id: "ag1", repo: "acme/api", target_type: "github_actions", installed_at: "2026-12-01T00:00:00Z",
  workflow_version: 3, post_as: "github_review", triggers: ["opened"], base: "main", branch: "devdigest/ci",
  pr_url: "https://github.com/acme/api/pull/9", manifest_hash: "h", workflow_path: "w.yml",
  check_name: "devdigest-review-rev", repository_id: 1, updated_at: "x", out_of_date: false,
};

const renderTab = () =>
  render(
    <NextIntlClientProvider locale="en" messages={{ ci, agents }}>
      <CiTab agent={AGENT} />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  h.query = "tab=ci";
  h.installs = { data: [], isLoading: false, isError: false };
  h.runs = { data: { items: [] }, isLoading: false, isError: false, hasNextPage: false };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("CiTab", () => {
  it("shows the empty state and Add to CI opens the wizard", () => {
    renderTab();
    expect(screen.getByText(ci.ciTab.empty)).toBeInTheDocument();
    expect(screen.queryByText(/wizard-open/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add to CI" }));
    expect(screen.getByText(/wizard-open step 0/)).toBeInTheDocument();
  });

  it("shows version, safe PR link, check name and ruleset note", () => {
    h.installs = { data: [INST], isLoading: false, isError: false };
    renderTab();
    expect(screen.getByText("v3")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View PR" })).toHaveAttribute("href", INST.pr_url);
    expect(screen.getByText("Required check name: devdigest-review-rev")).toBeInTheDocument();
    expect(screen.getByText(ci.ciTab.requiredCheckNote)).toBeInTheDocument();
    expect(screen.queryByText("Out of date")).toBeNull();
  });

  it("non-https PR url shows the no-PR text", () => {
    h.installs = { data: [{ ...INST, pr_url: "javascript:alert(1)", check_name: "" }], isLoading: false, isError: false };
    renderTab();
    expect(screen.queryByRole("link", { name: "View PR" })).toBeNull();
    expect(screen.getByText("No PR (zip)")).toBeInTheDocument();
    expect(screen.queryByText(/Required check name/)).toBeNull();
  });

  it("out of date -> Update opens the wizard on Preview", () => {
    h.installs = { data: [{ ...INST, out_of_date: true }], isLoading: false, isError: false };
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Update" }));
    expect(screen.getByText(/wizard-open step 1/)).toBeInTheDocument();
    expect(h.wizardProps.mock.calls.at(-1)?.[0].installation.id).toBe("i1");
  });

  it("Fail CI on lists 4 values and saves ci_fail_on", () => {
    renderTab();
    const select = screen.getByLabelText("Fail CI on");
    expect(select.querySelectorAll("option")).toHaveLength(4);
    fireEvent.change(select, { target: { value: "any" } });
    expect(h.update).toHaveBeenCalledWith({ id: "ag1", patch: { ci_fail_on: "any" } });
  });

  it("?wizard=1 opens the wizard once and closing drops the param", () => {
    h.query = "tab=ci&wizard=1";
    renderTab();
    expect(screen.getByText(/wizard-open/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("close-wizard"));
    expect(screen.queryByText(/wizard-open/)).toBeNull();
    expect(h.replace).toHaveBeenCalledWith("/agents/ag1?tab=ci");
  });

  it("run history opens the run drawer; its error names CI runs", () => {
    const run = {
      id: "r1", repo: "acme/api", pr_number: 4, pr_id: "p", status: "succeeded", verdict: "COMMENT", findings_count: 1, cost_usd: null,
      duration_s: 3, commit_sha: "abcdef1234", github_url: null, agent: "Rev", manifest_version: "mv1", model: "m",
    };
    h.runs = { data: { items: [run] }, isLoading: false, isError: true, hasNextPage: false };
    renderTab();
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load CI runs.");
    fireEvent.click(screen.getByRole("button", { name: "View: acme/api #4" }));
    expect(screen.getByText("mv1")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open pull request" })).toHaveAttribute("href", "/repos/repo-1/pulls/4");
  });

  it("shows the error even when data is present", () => {
    h.installs = { data: [INST], isLoading: false, isError: true, refetch: vi.fn() };
    renderTab();
    expect(screen.getByText(ci.ciTab.error)).toBeInTheDocument();
    expect(screen.getByText("v3")).toBeInTheDocument();
  });
});
