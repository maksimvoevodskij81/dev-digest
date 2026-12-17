import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../messages/en/multiAgent.json";

const mocks = vi.hoisted(() => ({ latest: { data: undefined as unknown, isPending: false }, post: vi.fn() }));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/repo-not-found", () => ({ RepoNotFound: () => <div>NOREPO</div> }));
vi.mock("@/lib/repo-context", () => ({ useRepoNotFound: () => false }));
vi.mock("@/lib/hooks/multi-agent", () => ({ useLatestMultiRun: () => mocks.latest }));
vi.mock("../MultiRunResults", () => ({ MultiRunResults: ({ multiRunId }: { multiRunId: string }) => <div>RESULTS {multiRunId}</div> }));
vi.mock("../ConfigureRun", () => ({
  ConfigureRun: ({ initialPrId }: { initialPrId?: string }) => <div>CONFIGURE {initialPrId}</div>,
}));

import { MultiAgentHomeView } from "./MultiAgentHomeView";

afterEach(cleanup);
const ui = (props = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ multiAgent: messages }}>
      <MultiAgentHomeView repoId="r1" {...props} />
    </NextIntlClientProvider>,
  );

describe("MultiAgentHomeView", () => {
  it("shows the latest multi-run of the PR", () => {
    mocks.latest = { data: { multi_run: { id: "m9" } }, isPending: false };
    ui({ prId: "p1" });
    expect(screen.getByText("RESULTS m9")).toBeTruthy();
  });
  it("shows Configure run when there is no multi-run, or new=1", () => {
    mocks.latest = { data: { multi_run: null }, isPending: false };
    ui({ prId: "p1" });
    expect(screen.getByText("CONFIGURE p1")).toBeTruthy();
    cleanup();
    mocks.latest = { data: { multi_run: { id: "m9" } }, isPending: false };
    ui({ prId: "p1", forceNew: true });
    expect(screen.getByText("CONFIGURE p1")).toBeTruthy();
    expect(mocks.post).not.toHaveBeenCalled();
  });
});
