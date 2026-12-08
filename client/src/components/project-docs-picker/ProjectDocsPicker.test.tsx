import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AttachmentsView, ProjectDoc, ProjectDocList } from "@devdigest/shared/contracts/project-context.js";
import messages from "../../../messages/en/context.json";

let repo: { id: string; full_name: string } | null = { id: "r1", full_name: "acme/web" };
let docsData: ProjectDocList | undefined;
let viewData: AttachmentsView | undefined;
const saveMutate = vi.fn();

vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ activeRepo: repo }) }));
vi.mock("@/lib/hooks/project-context", () => ({
  useProjectDocs: () => ({ data: docsData, isError: false, refetch: vi.fn() }),
  useOwnerAttachments: () => ({ data: viewData, isError: false, refetch: vi.fn() }),
  useSaveOwnerAttachments: () => ({ mutate: saveMutate, isPending: false, isError: false }),
  useProjectDocContent: (_r: string, path: string) => ({
    isLoading: false,
    isError: false,
    data: { path, type: "spec", tokens: 1, text: "BODY TEXT", truncated: false },
  }),
}));

import { ProjectDocsPicker } from "./ProjectDocsPicker";

const doc = (path: string, o: Partial<ProjectDoc> = {}): ProjectDoc => ({
  path,
  type: "spec",
  size_bytes: 100,
  tokens: 100,
  tokens_estimated: false,
  updated_at: null,
  used_by_agents: 0,
  ...o,
});
const list = (docs: ProjectDoc[], o: Partial<ProjectDocList> = {}): ProjectDocList => ({
  status: "ok",
  roots: ["**/{specs,docs,insights}/**/*.md"],
  truncated: false,
  docs,
  ...o,
});
const view = (paths: string[] = [], not_in_repo: string[] = []): AttachmentsView => ({
  repo_id: "r1",
  paths,
  not_in_repo,
});

const ui = () => (
  <NextIntlClientProvider locale="en" messages={{ context: messages }}>
    <ProjectDocsPicker ownerKind="agent" ownerId="a1" />
  </NextIntlClientProvider>
);

afterEach(() => {
  cleanup();
  repo = { id: "r1", full_name: "acme/web" };
  docsData = undefined;
  viewData = undefined;
  saveMutate.mockReset();
});

describe("ProjectDocsPicker", () => {
  it("search filters by path, case-insensitive", () => {
    docsData = list([doc("specs/a.md"), doc("docs/b.md")]);
    viewData = view();
    render(ui());
    fireEvent.change(screen.getByLabelText("Search documents"), { target: { value: "SPEC" } });
    expect(screen.getByText("specs/a.md")).toBeInTheDocument();
    expect(screen.queryByText("docs/b.md")).toBeNull();
  });

  it("shows selected count and token total", () => {
    docsData = list([doc("a.md", { tokens: 120 }), doc("b.md", { tokens: 30 })]);
    viewData = view();
    render(ui());
    fireEvent.click(screen.getByRole("checkbox", { name: "Attach a.md" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Attach b.md" }));
    expect(screen.getByText(/2 selected · 150 tokens total/)).toBeInTheDocument();
    expect(screen.queryByText(/Over the budget/)).toBeNull();
  });

  it("warns above the 16000-token budget", () => {
    docsData = list([doc("a.md", { tokens: 9000 }), doc("b.md", { tokens: 8000 })]);
    viewData = view();
    render(ui());
    fireEvent.click(screen.getByRole("checkbox", { name: "Attach a.md" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Attach b.md" }));
    expect(screen.getByRole("alert").textContent).toMatch(/Over the budget of 16000/);
  });

  it("detaches a not-listed path; an unrelated not-listed path is in neither array", () => {
    docsData = list([doc("a.md")]);
    viewData = view(["gone.md", "other.md"], ["gone.md", "other.md"]);
    render(ui());
    expect(screen.getAllByText("not in this repo")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Detach gone.md" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saveMutate.mock.calls[0]?.[0]).toEqual({ repo_id: "r1", paths: [], detach: ["gone.md"] });
  });

  it("resets a dirty draft when the active repo changes", () => {
    docsData = list([doc("a.md")]);
    viewData = view();
    const { rerender } = render(ui());
    const box = () => screen.getByRole("checkbox", { name: "Attach a.md" }) as HTMLInputElement;
    fireEvent.click(box());
    expect(box().checked).toBe(true);
    repo = { id: "r2", full_name: "acme/api" };
    rerender(ui());
    expect(box().checked).toBe(false);
    expect(screen.getByText("Repository: acme/api")).toBeInTheDocument();
  });

  it("opens the preview with Enter on the focused Preview button", () => {
    docsData = list([doc("a.md")]);
    viewData = view();
    render(ui());
    const btn = screen.getByRole("button", { name: "Preview a.md" });
    btn.focus();
    expect(document.activeElement).toBe(btn);
    fireEvent.keyDown(btn, { key: "Enter" });
    fireEvent.click(btn); // a real browser turns Enter on a button into a click
    expect(screen.getByText("BODY TEXT")).toBeInTheDocument();
  });

  it("renders not_cloned, no-match (with roots) and no-repo states", () => {
    docsData = list([], { status: "not_cloned" });
    viewData = view();
    render(ui());
    expect(screen.getByText("Repository is not cloned yet")).toBeInTheDocument();
    cleanup();
    docsData = list([doc("a.md")]);
    render(ui());
    fireEvent.change(screen.getByLabelText("Search documents"), { target: { value: "zzz" } });
    expect(screen.getByText(/\*\*\/\{specs,docs,insights\}\/\*\*\/\*\.md/)).toBeInTheDocument();
    cleanup();
    repo = null;
    render(ui());
    expect(screen.getByText("Pick a repository")).toBeInTheDocument();
  });

  it("disables a too-large unattached doc; an attached one can be unchecked", () => {
    const big = 600 * 1024;
    docsData = list([doc("big.md", { size_bytes: big }), doc("bigatt.md", { size_bytes: big })]);
    viewData = view(["bigatt.md"]);
    render(ui());
    expect(screen.getByRole("checkbox", { name: "Attach big.md" })).toBeDisabled();
    expect(screen.getByText("too large to attach")).toBeInTheDocument();
    const att = screen.getByRole("checkbox", { name: "Attach bigatt.md" }) as HTMLInputElement;
    expect(att).not.toBeDisabled();
    fireEvent.click(att);
    expect(att.checked).toBe(false);
  });

  it("marks estimates and never shows old index or edit copy", () => {
    docsData = list([doc("a.md", { tokens: 130, tokens_estimated: true })]);
    viewData = view(["a.md"]);
    const { container } = render(ui());
    expect(screen.getByText("~130 tokens (estimate)")).toBeInTheDocument();
    expect(screen.getByText(/includes estimates/)).toBeInTheDocument();
    const text = container.textContent ?? "";
    for (const bad of ["chunks", "Re-index", "Resync", ".devdigest/specs/"]) expect(text).not.toContain(bad);
    expect(screen.queryByRole("button", { name: /edit/i })).toBeNull();
  });
});
