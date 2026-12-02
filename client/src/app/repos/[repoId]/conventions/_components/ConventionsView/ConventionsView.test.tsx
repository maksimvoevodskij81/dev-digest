import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Convention, ConventionList } from "@devdigest/shared/contracts/conventions";
import messages from "../../../../../../../messages/en/conventions.json";

type QueryState = {
  data?: ConventionList;
  isLoading?: boolean;
  isError?: boolean;
  error?: Error | null;
};
type ExtractState = { isPending?: boolean; isError?: boolean; error?: Error | null };

let query: QueryState = {};
let extractState: ExtractState = {};
const extractMutate = vi.fn();
const patchMutate = vi.fn();
const refetch = vi.fn();

vi.mock("@/lib/hooks/conventions", () => ({
  useConventions: () => ({ isLoading: false, isError: false, error: null, refetch, ...query }),
  useExtractConventions: () => ({ mutate: extractMutate, isPending: false, isError: false, error: null, ...extractState }),
  usePatchConvention: () => ({ mutate: patchMutate }),
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({
    repos: [{ id: "r1", full_name: "acme/web", default_branch: "main" }],
  }),
  useRepoNotFound: () => false,
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("./_components/CreateConventionSkillModal", () => ({
  CreateConventionSkillModal: ({ acceptedCount }: { acceptedCount: number }) => (
    <div role="dialog">modal:{acceptedCount}</div>
  ),
}));

import { ConventionsView } from "./ConventionsView";

afterEach(() => {
  cleanup();
  query = {};
  extractState = {};
  extractMutate.mockReset();
  patchMutate.mockReset();
});

const conv = (id: string, status: Convention["status"]): Convention => ({
  id,
  rule: `Rule ${id}`,
  category: "naming",
  evidence_path: "src/x.ts",
  evidence_snippet: `snippet ${id}`,
  evidence_line_start: 1,
  evidence_line_end: 2,
  confidence: 0.5,
  accepted: status === "accepted",
  status,
  updated_at: "2026-12-01T00:00:00Z",
});
const SCAN = {
  scanned_at: new Date(Date.now() - 3 * 60_000).toISOString(),
  sample_count: 14,
  kept_count: 2,
  dropped_count: 1,
  model: "mock",
};

function renderView() {
  render(
    <NextIntlClientProvider locale="en" messages={{ conventions: messages }}>
      <ConventionsView repoId="r1" />
    </NextIntlClientProvider>,
  );
}

describe("ConventionsView", () => {
  it("never scanned → empty state; Run extraction and Run Scan both start a scan", () => {
    query = { data: { scan: null, items: [] } };
    renderView();
    expect(screen.getByText("Conventions in")).toBeInTheDocument();
    expect(screen.getByText("acme/web")).toBeInTheDocument();
    expect(screen.getByText(messages.page.empty.title)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create skill" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Run extraction" }));
    fireEvent.click(screen.getByRole("button", { name: "Run Scan" }));
    expect(extractMutate).toHaveBeenCalledTimes(2);
  });

  it("shows a loading skeleton and no empty state while the list loads", () => {
    query = { isLoading: true };
    renderView();
    expect(screen.queryByText(messages.page.empty.title)).toBeNull();
  });

  it("load error → ErrorState with the server message and retry", () => {
    query = { isError: true, error: new Error("Repo is not cloned") };
    renderView();
    expect(screen.getByRole("alert")).toHaveTextContent("Repo is not cloned");
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(refetch).toHaveBeenCalled();
  });

  it("extraction error shows the server message", () => {
    query = { data: { scan: null, items: [] } };
    extractState = { isError: true, error: new Error("Model call failed: 401") };
    renderView();
    expect(screen.getByRole("alert")).toHaveTextContent(messages.page.extractionFailed);
    expect(screen.getByRole("alert")).toHaveTextContent("Model call failed: 401");
  });

  it("scanning → Scanning… disabled button and a status banner", () => {
    query = { data: { scan: null, items: [] } };
    extractState = { isPending: true };
    renderView();
    const btns = screen.getAllByRole("button", { name: /Scanning…/ });
    expect(btns[0]).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent(messages.page.scanningBody);
    expect(screen.queryByText(messages.page.empty.title)).toBeNull();
  });

  it("list after a scan: Re-scan label, summary, K of M; Create skill disabled with 0 accepted", () => {
    query = { data: { scan: SCAN, items: [conv("a", "pending"), conv("b", "rejected")] } };
    renderView();
    expect(screen.getByRole("button", { name: "Re-scan" })).toBeInTheDocument();
    expect(screen.getByText(/Detected from 14 sample files · last scan 3 minutes ago/)).toBeInTheDocument();
    expect(screen.getByText("0 of 2")).toBeInTheDocument();
    expect(screen.getByText("Rule a")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create skill" })).toBeDisabled();
  });

  it("Create skill enabled with an accepted convention and opens the modal", () => {
    query = { data: { scan: SCAN, items: [conv("a", "accepted"), conv("b", "pending")] } };
    renderView();
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    const create = screen.getByRole("button", { name: "Create skill" });
    expect(create).toBeEnabled();
    fireEvent.click(create);
    expect(screen.getByRole("dialog")).toHaveTextContent("modal:1");
  });

  it("card actions patch the right convention", () => {
    query = { data: { scan: SCAN, items: [conv("a", "pending")] } };
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(patchMutate).toHaveBeenCalledWith({ id: "a", patch: { status: "accepted" } });
  });
});
