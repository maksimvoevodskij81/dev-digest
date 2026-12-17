import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { CiRunDetail } from "@devdigest/shared/contracts/ci-export";
import messages from "../../../messages/en/ci.json";
import { CiRunsTable } from "./CiRunsTable";

afterEach(cleanup);

const RUN: CiRunDetail = {
  id: "r1", ci_installation_id: null, pr_number: 12, ran_at: null, status: "succeeded",
  findings_count: 3, cost_usd: null, github_url: "https://github.com/a/b/actions/runs/1",
  source: null, agent: "Reviewer", duration_s: 65, repo: "a/b",
  commit_sha: "0123456789abcdef", verdict: "approve", agent_run_id: null, agent_id: null,
  manifest_version: null, model: null, pr_id: null, run_attempt: 1,
};

function setup(runs: CiRunDetail[], onOpen = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ ci: messages }}>
      <CiRunsTable runs={runs} onOpen={onOpen} />
    </NextIntlClientProvider>,
  );
  return onOpen;
}

describe("CiRunsTable", () => {
  it("shows all 9 columns, unknown cost, 7-char SHA", () => {
    setup([RUN]);
    expect(screen.getAllByRole("columnheader")).toHaveLength(9);
    expect(screen.getByText("unknown")).toBeInTheDocument();
    expect(screen.queryByText(/\$0\.00/)).not.toBeInTheDocument();
    expect(screen.getByText("0123456")).toBeInTheDocument();
    expect(screen.getByText("1m 05s")).toBeInTheDocument();
    expect(screen.getByText("(Succeeded)")).toBeInTheDocument();
  });

  it("labels the contract status no_findings", () => {
    setup([{ ...RUN, status: "no_findings" }]);
    expect(screen.getByText("(No findings)")).toBeInTheDocument();
  });

  it("shows a real 0 cost as a cost", () => {
    setup([{ ...RUN, cost_usd: 0 }]);
    expect(screen.getByText("$0")).toBeInTheDocument();
  });

  it("Actions link opens in a new tab and does not open the row", () => {
    const onOpen = setup([RUN]);
    const a = screen.getByRole("link", { name: "Open in GitHub Actions" });
    expect(a).toHaveAttribute("target", "_blank");
    expect(a).toHaveAttribute("rel", "noopener noreferrer");
    fireEvent.click(a);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("renders no link for a non-https url", () => {
    setup([{ ...RUN, github_url: "javascript:alert(1)" }]);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("opens from a row click and from the focusable PR button", () => {
    const onOpen = setup([RUN]);
    fireEvent.click(screen.getByRole("button", { name: "View: a/b #12" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith("r1");
    fireEvent.click(screen.getByText("Reviewer"));
    expect(onOpen).toHaveBeenCalledTimes(2);
  });
});
