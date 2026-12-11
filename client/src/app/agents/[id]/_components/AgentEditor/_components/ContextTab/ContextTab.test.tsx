import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AttachmentsView, ProjectDocList } from "@devdigest/shared/contracts/project-context.js";
import agentsMessages from "../../../../../../../../messages/en/agents.json";
import contextMessages from "../../../../../../../../messages/en/context.json";

let viewData: AttachmentsView;
const docsData: ProjectDocList = {
  status: "ok",
  roots: ["**/{specs,docs,insights}/**/*.md"],
  truncated: false,
  docs: [
    { path: "specs/a.md", type: "spec", size_bytes: 10, tokens: 10, tokens_estimated: false, updated_at: null, used_by_agents: 0 },
    { path: "docs/b.md", type: "doc", size_bytes: 10, tokens: 20, tokens_estimated: false, updated_at: null, used_by_agents: 0 },
  ],
};
const saveMutate = vi.fn();

vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: { id: "r1", full_name: "acme/web" } }),
}));
vi.mock("@/lib/hooks/project-context", () => ({
  useProjectDocs: () => ({ data: docsData, isError: false, refetch: vi.fn() }),
  useOwnerAttachments: () => ({ data: viewData, isError: false, refetch: vi.fn() }),
  useSaveOwnerAttachments: () => ({ mutate: saveMutate, isPending: false, isError: false }),
  useProjectDocContent: () => ({ isLoading: false, isError: false, data: undefined }),
}));

import { ContextTab } from "./ContextTab";

afterEach(() => {
  cleanup();
  saveMutate.mockReset();
});

function renderTab() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ agents: agentsMessages, context: contextMessages }}>
      <ContextTab agentId="ag1" />
    </NextIntlClientProvider>,
  );
}

describe("Agent ContextTab", () => {
  it("renders the heading, the active repo name and its docs", () => {
    viewData = { repo_id: "r1", paths: [], not_in_repo: [] };
    renderTab();
    expect(screen.getByText("Project context")).toBeInTheDocument();
    expect(screen.getByText(/acme\/web/)).toBeInTheDocument();
    expect(screen.getByText("specs/a.md")).toBeInTheDocument();
    expect(screen.getByText("docs/b.md")).toBeInTheDocument();
  });

  it("check + Save sends { repo_id, paths, detach }", () => {
    viewData = { repo_id: "r1", paths: [], not_in_repo: [] };
    renderTab();
    fireEvent.click(screen.getByRole("checkbox", { name: "Attach specs/a.md" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saveMutate).toHaveBeenCalledTimes(1);
    expect(saveMutate.mock.calls[0]![0]).toEqual({ repo_id: "r1", paths: ["specs/a.md"], detach: [] });
  });

  it("shows an attached path missing from the active repo as not in this repo", () => {
    viewData = { repo_id: "r1", paths: ["gone/x.md"], not_in_repo: ["gone/x.md"] };
    renderTab();
    expect(screen.getByText("gone/x.md")).toBeInTheDocument();
    expect(screen.getByText("not in this repo")).toBeInTheDocument();
  });
});
