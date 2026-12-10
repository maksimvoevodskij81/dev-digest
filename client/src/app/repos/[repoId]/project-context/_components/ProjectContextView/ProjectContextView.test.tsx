import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, renderHook, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { DocAttachedTo, ProjectDoc, ProjectDocList } from "@devdigest/shared/contracts/project-context.js";
import messages from "../../../../../../../messages/en/context.json";
import shellMessages from "../../../../../../../messages/en/shell.json";

let docsData: ProjectDocList | undefined;
let attachedData: DocAttachedTo | undefined;
const toggleMutate = vi.fn();
const push = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/theme", () => ({ useTheme: () => ({ theme: "light", toggle: vi.fn() }) }));
vi.mock("../../../../../../lib/theme", () => ({ useTheme: () => ({ theme: "light", toggle: vi.fn() }) }));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ repos: [{ id: "r1", full_name: "acme/web" }], repoId: "r1" }),
  useRepoNotFound: () => false,
}));
vi.mock("../../../../../../lib/repo-context", () => ({
  useActiveRepo: () => ({ repos: [{ id: "r1", full_name: "acme/web" }], repoId: "r1" }),
  useRepoNotFound: () => false,
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/hooks/agents", () => ({
  useAgents: () => ({ isLoading: false, data: [{ id: "a1", name: "Security agent" }] }),
}));
vi.mock("@/lib/hooks/skills", () => ({
  useSkills: () => ({ isLoading: false, data: [{ id: "s1", name: "Style skill" }] }),
}));
vi.mock("@/lib/hooks/project-context", () => ({
  useProjectDocs: () => ({ data: docsData, isError: false, refetch: vi.fn() }),
  useProjectDocContent: (_r: string, path: string) => ({
    isLoading: false,
    isError: false,
    data: { path, type: "spec", tokens: 1, text: "PREVIEW BODY", truncated: false },
  }),
  useDocAttachedTo: () => ({ data: attachedData, isLoading: false, isError: false, refetch: vi.fn() }),
  useToggleDocAttachment: () => ({ mutate: toggleMutate, isPending: false, isError: false }),
}));

import { ProjectContextView } from "./ProjectContextView";
import { useShellCommands } from "@/components/app-shell/hooks/useShellCommands";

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

const ui = () => (
  <NextIntlClientProvider locale="en" messages={{ context: messages }}>
    <ProjectContextView repoId="r1" />
  </NextIntlClientProvider>
);

afterEach(() => {
  cleanup();
  docsData = undefined;
  attachedData = undefined;
  toggleMutate.mockReset();
});

describe("ProjectContextView", () => {
  it("lists docs with path, type, tokens and used-by count", () => {
    docsData = list([doc("specs/a.md", { tokens: 120, used_by_agents: 2 }), doc("docs/b.md", { tokens_estimated: true, tokens: 9 })]);
    render(ui());
    expect(screen.getByText("specs/a.md")).toBeInTheDocument();
    expect(screen.getByText("120 tokens")).toBeInTheDocument();
    expect(screen.getByText("used by 2 agents")).toBeInTheDocument();
    expect(screen.getByText("~9 tokens (estimate)")).toBeInTheDocument();
    expect(screen.getByText("acme/web", { exact: false })).toBeInTheDocument();
  });

  it("search filters case-insensitively", () => {
    docsData = list([doc("specs/a.md"), doc("docs/b.md")]);
    render(ui());
    fireEvent.change(screen.getByLabelText("Search documents"), { target: { value: "SPEC" } });
    expect(screen.getByText("specs/a.md")).toBeInTheDocument();
    expect(screen.queryByText("docs/b.md")).toBeNull();
  });

  it("selecting a doc via its button shows the preview and the Agents / Skills tabs", () => {
    docsData = list([doc("specs/a.md")]);
    attachedData = { path: "specs/a.md", agents: [], skills: [] };
    render(ui());
    const btn = screen.getByRole("button", { name: "Select specs/a.md" });
    expect(btn.tagName).toBe("BUTTON");
    btn.focus();
    fireEvent.click(btn);
    expect(screen.getByText("PREVIEW BODY")).toBeInTheDocument();
    expect(screen.getByText("Attached to")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Agents" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Skills" }));
    expect(screen.getByRole("checkbox", { name: "Attach to Style skill" })).toBeInTheDocument();
  });

  it("checking an agent sends one attach toggle", () => {
    docsData = list([doc("specs/a.md")]);
    attachedData = { path: "specs/a.md", agents: [], skills: [] };
    render(ui());
    fireEvent.click(screen.getByRole("button", { name: "Select specs/a.md" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Attach to Security agent" }));
    expect(toggleMutate).toHaveBeenCalledTimes(1);
    expect(toggleMutate).toHaveBeenCalledWith({
      path: "specs/a.md",
      owner_kind: "agent",
      owner_id: "a1",
      attached: true,
    });
  });

  it("disables attaching a too-large doc but still allows detaching", () => {
    docsData = list([doc("specs/big.md", { size_bytes: 600 * 1024 })]);
    attachedData = { path: "specs/big.md", agents: [{ id: "a1", name: "Security agent" }], skills: [] };
    render(ui());
    fireEvent.click(screen.getByRole("button", { name: "Select specs/big.md" }));
    expect(screen.getByRole("checkbox", { name: "Attach to Security agent" })).not.toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Skills" }));
    expect(screen.getByRole("checkbox", { name: "Attach to Style skill" })).toBeDisabled();
  });

  it("has no edit, create, rename or delete control and no re-index text", () => {
    docsData = list([doc("specs/a.md")]);
    attachedData = { path: "specs/a.md", agents: [], skills: [] };
    const { container } = render(ui());
    fireEvent.click(screen.getByRole("button", { name: "Select specs/a.md" }));
    expect(screen.queryByRole("button", { name: /edit|create|rename|delete/i })).toBeNull();
    expect(container.textContent ?? "").not.toMatch(/chunks|re-index/i);
  });

  it("renders the not_cloned and no-match empty states", () => {
    docsData = list([], { status: "not_cloned" });
    const first = render(ui());
    expect(screen.getByText("Repository is not cloned yet")).toBeInTheDocument();
    first.unmount();
    docsData = list([]);
    render(ui());
    expect(screen.getByText("No documents found")).toBeInTheDocument();
    expect(screen.getByText(/specs,docs,insights/)).toBeInTheDocument();
  });

  it("command palette has Go to Project Context", () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <NextIntlClientProvider locale="en" messages={{ shell: shellMessages }}>
        {children}
      </NextIntlClientProvider>
    );
    const { result } = renderHook(() => useShellCommands(), { wrapper });
    const cmd = result.current.find((c) => c.label === "Go to Project Context");
    expect(cmd).toBeTruthy();
    cmd?.run();
    expect(push).toHaveBeenCalledWith("/repos/r1/project-context");
  });
});
