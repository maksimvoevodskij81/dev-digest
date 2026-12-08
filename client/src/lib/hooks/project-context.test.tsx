import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const get = vi.fn();
const put = vi.fn();
vi.mock("../api", () => ({
  api: { get: (...a: unknown[]) => get(...a), put: (...a: unknown[]) => put(...a) },
}));

import {
  projectContextKeys,
  useDocAttachedTo,
  useOwnerAttachments,
  useProjectDocContent,
  useProjectDocs,
  useSaveOwnerAttachments,
  useToggleDocAttachment,
} from "./project-context";

const REPO = "11111111-1111-4111-8111-111111111111";
const OWNER = "22222222-2222-4222-8222-222222222222";

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

beforeEach(() => {
  get.mockReset();
  put.mockReset();
});

describe("project-context queries", () => {
  it("useProjectDocs fetches the docs list under its key", async () => {
    get.mockResolvedValue({ status: "ok", roots: [], truncated: false, docs: [] });
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useProjectDocs(REPO), { wrapper });
    await waitFor(() => expect(result.current.data?.status).toBe("ok"));
    expect(get).toHaveBeenCalledWith(`/repos/${REPO}/project-context/docs`);
    expect(qc.getQueryData(["project-docs", REPO])).toBeDefined();
  });

  it("useProjectDocs is disabled without repoId", () => {
    const { wrapper } = setup();
    renderHook(() => useProjectDocs(null), { wrapper });
    expect(get).not.toHaveBeenCalled();
  });

  it("useProjectDocContent encodes the path and needs repo and path", async () => {
    get.mockResolvedValue({ path: "docs/a b.md", text: "x" });
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useProjectDocContent(REPO, "docs/a b.md"), { wrapper });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(get).toHaveBeenCalledWith(`/repos/${REPO}/project-context/doc?path=docs%2Fa%20b.md`);
    expect(qc.getQueryData(["project-doc", REPO, "docs/a b.md"])).toBeDefined();
    get.mockClear();
    renderHook(() => useProjectDocContent(REPO, null), { wrapper });
    expect(get).not.toHaveBeenCalled();
  });

  it("useOwnerAttachments hits the agent and skill URLs with ?repoId", async () => {
    get.mockResolvedValue({ repo_id: REPO, paths: [], not_in_repo: [] });
    const { qc, wrapper } = setup();
    const a = renderHook(() => useOwnerAttachments("agent", OWNER, REPO), { wrapper });
    const s = renderHook(() => useOwnerAttachments("skill", OWNER, REPO), { wrapper });
    await waitFor(() => expect(a.result.current.data).toBeDefined());
    await waitFor(() => expect(s.result.current.data).toBeDefined());
    expect(get).toHaveBeenCalledWith(`/agents/${OWNER}/project-context?repoId=${REPO}`);
    expect(get).toHaveBeenCalledWith(`/skills/${OWNER}/project-context?repoId=${REPO}`);
    expect(qc.getQueryData(["project-context-attachments", "agent", OWNER, REPO])).toBeDefined();
  });

  it("useDocAttachedTo fetches attached-to for the path", async () => {
    get.mockResolvedValue({ path: "docs/a.md", agents: [], skills: [] });
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useDocAttachedTo(REPO, "docs/a.md"), { wrapper });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(get).toHaveBeenCalledWith(`/repos/${REPO}/project-context/attached-to?path=docs%2Fa.md`);
    expect(qc.getQueryData(projectContextKeys.attachedTo(REPO, "docs/a.md"))).toBeDefined();
  });
});

describe("useSaveOwnerAttachments", () => {
  it("PUTs repo_id, paths and detach (no text) and invalidates by prefix", async () => {
    put.mockResolvedValue({ repo_id: REPO, paths: ["docs/a.md"], not_in_repo: [] });
    const { qc, wrapper } = setup();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useSaveOwnerAttachments("agent", OWNER), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ repo_id: REPO, paths: ["docs/a.md"], detach: ["old.md"] });
    });
    expect(put).toHaveBeenCalledWith(`/agents/${OWNER}/project-context`, {
      repo_id: REPO,
      paths: ["docs/a.md"],
      detach: ["old.md"],
    });
    const body = put.mock.calls[0]![1] as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["detach", "paths", "repo_id"]);
    const keys = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        ["project-context-attachments"],
        ["project-doc-attached-to"],
        ["project-docs"],
      ]),
    );
  });

  it("uses the skills URL and defaults detach to []", async () => {
    put.mockResolvedValue({});
    const { wrapper } = setup();
    const { result } = renderHook(() => useSaveOwnerAttachments("skill", OWNER), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ repo_id: REPO, paths: [] });
    });
    expect(put).toHaveBeenCalledWith(`/skills/${OWNER}/project-context`, {
      repo_id: REPO,
      paths: [],
      detach: [],
    });
  });
});

describe("useToggleDocAttachment", () => {
  it("PUTs the toggle body and refetches an active owner attachments query", async () => {
    get.mockResolvedValue({ repo_id: REPO, paths: [], not_in_repo: [] });
    put.mockResolvedValue({ path: "docs/a.md", agents: [], skills: [] });
    const { wrapper } = setup();
    const view = renderHook(() => useOwnerAttachments("agent", OWNER, REPO), { wrapper });
    await waitFor(() => expect(view.result.current.data).toBeDefined());
    expect(get).toHaveBeenCalledTimes(1);

    const toggle = renderHook(() => useToggleDocAttachment(REPO), { wrapper });
    const body = { path: "docs/a.md", owner_kind: "agent" as const, owner_id: OWNER, attached: true };
    await act(async () => {
      await toggle.result.current.mutateAsync(body);
    });
    expect(put).toHaveBeenCalledWith(`/repos/${REPO}/project-context/attachments`, body);
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  });
});
