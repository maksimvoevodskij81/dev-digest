import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import contextMessages from "../../../../../../../../messages/en/context.json";
import skillsMessages from "../../../../../../../../messages/en/skills.json";

vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ activeRepo: { id: "r1", full_name: "acme/web" } }) }));

const calls: { method: string; path: string; body?: unknown }[] = [];
vi.mock("@/lib/api", () => ({
  api: {
    get: vi.fn(async (path: string) => {
      calls.push({ method: "GET", path });
      if (path.includes("/project-context/docs")) {
        return {
          status: "ok",
          roots: [],
          truncated: false,
          docs: [
            { path: "specs/a.md", type: "spec", size_bytes: 10, tokens: 5, tokens_estimated: false, updated_at: null, used_by_agents: 0 },
          ],
        };
      }
      return { repo_id: "r1", paths: [], not_in_repo: [] };
    }),
    put: vi.fn(async (path: string, body?: unknown) => {
      calls.push({ method: "PUT", path, body });
      return { repo_id: "r1", paths: ["specs/a.md"], not_in_repo: [] };
    }),
  },
}));

import { ProjectContextSection } from "./ProjectContextSection";

afterEach(() => {
  cleanup();
  calls.length = 0;
});

describe("ProjectContextSection", () => {
  it("renders heading, search and checkboxes; Save puts only project-context (no version bump)", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <NextIntlClientProvider locale="en" messages={{ context: contextMessages, skills: skillsMessages }}>
          <ProjectContextSection skillId="s1" />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByRole("heading", { name: "Project context to use" })).toBeInTheDocument();
    expect(await screen.findByLabelText("Search documents")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Attach specs/a.md" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const puts = calls.filter((c) => c.method === "PUT");
    expect(puts).toHaveLength(1);
    expect(puts[0]).toMatchObject({
      path: "/skills/s1/project-context",
      body: { repo_id: "r1", paths: ["specs/a.md"], detach: [] },
    });
    expect(puts.some((c) => c.path === "/skills/s1")).toBe(false);
  });
});
