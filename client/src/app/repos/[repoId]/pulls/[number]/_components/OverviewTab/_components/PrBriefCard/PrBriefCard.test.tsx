import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, type UseQueryResult } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { PrBriefResponse } from "@devdigest/shared/contracts/brief-api.js";
import brief from "../../../../../../../../../../messages/en/brief.json";
import prReview from "../../../../../../../../../../messages/en/prReview.json";
import runs from "../../../../../../../../../../messages/en/runs.json";
import { PrBriefCard } from "./PrBriefCard";

const fetchMock = vi.fn();
beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

const META = {
  head_sha: "h1",
  generated_at: "2026-12-08T10:00:00.000Z",
  provider: "p",
  model: "m",
  attempts: 1,
  input_tokens: 100,
  budget_tokens: 5700,
  missing: [] as PrBriefResponse["meta"] extends infer M ? (M extends { missing: infer X } ? X : never) : never,
  blast_reason: null,
  blast_partial: false,
  specs_used: [],
  truncated: [],
  dropped: { risk_file_refs: 0, risks: 0, review_focus: 0 },
};

function makeResponse(over: Partial<PrBriefResponse> = {}, metaOver: Record<string, unknown> = {}): PrBriefResponse {
  return {
    pr_id: "pr1",
    current_head_sha: "h1",
    stale: false,
    meta: { ...META, ...metaOver } as PrBriefResponse["meta"],
    brief: {
      intent: { intent: "", in_scope: [], out_of_scope: [] },
      blast: { changed_symbols: [], downstream: [], summary: "" },
      history: { history: [] },
      summary: "Adds caching to settings.",
      risks: {
        risks: [
          { kind: "sec", title: "Race in cache", explanation: "Two writers.", severity: "medium", file_refs: ["a.ts", "gone.ts"] },
        ],
      },
      review_focus: [
        { file: "./a.ts", line: 12, reason: "check the lock" },
        { file: "nope.ts", line: 4, reason: "outside" },
      ],
    },
    ...over,
  };
}

function fakeQuery(data: PrBriefResponse | undefined, over: Record<string, unknown> = {}) {
  return {
    data,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    ...over,
  } as unknown as UseQueryResult<PrBriefResponse>;
}

const REVIEW = { verdict: "request_changes" as const, score: 42, summary: "Needs work.", findingsCount: 2, blockers: 1, agentName: "Sec" };

function renderCard(q: UseQueryResult<PrBriefResponse>, opts: { latestReview?: typeof REVIEW | null; onOpenFile?: ReturnType<typeof vi.fn> } = {}) {
  const onOpenFile = opts.onOpenFile ?? vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>
      <NextIntlClientProvider locale="en" messages={{ brief, prReview, runs }}>
        <PrBriefCard prId="pr1" brief={q} latestReview={opts.latestReview ?? null} diffPaths={["a.ts", "b.ts"]} onOpenFile={onOpenFile} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return onOpenFile;
}

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  );
}

describe("PrBriefCard", () => {
  it("empty: shows hint and Generate, no POST on mount", () => {
    renderCard(fakeQuery(makeResponse({ brief: null, meta: null })));
    expect(screen.getByText(brief.unavailable)).toBeInTheDocument();
    expect(screen.getByText(brief.unavailableHint)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate" })).toBeEnabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("generate: aria-busy and disabled while pending, then the brief appears", async () => {
    let resolve!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((r) => (resolve = r)));
    renderCard(fakeQuery(undefined));
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Generating/ })).toBeDisabled());
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![1].method).toBe("POST");
    resolve(new Response(JSON.stringify(makeResponse()), { status: 200, headers: { "content-type": "application/json" } }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Generating/ })).toBeNull());
  });

  it("shows the Generated without line with the blast reason and partial note", () => {
    renderCard(fakeQuery(makeResponse({}, { missing: ["intent", "blast", "specs"], blast_reason: "index_failed" })));
    expect(screen.getByText("Generated without: Intent, Blast radius (index_failed), attached specs")).toBeInTheDocument();
  });

  it("banner: shown with the review score, hidden when latestReview is null", () => {
    renderCard(fakeQuery(makeResponse()), { latestReview: REVIEW });
    expect(screen.getByText("42")).toBeInTheDocument();
    cleanup();
    renderCard(fakeQuery(makeResponse()), { latestReview: null });
    expect(screen.queryByText("42")).toBeNull();
  });

  it("risk file opens the diff with the first focus line; null when none", () => {
    const on = renderCard(fakeQuery(makeResponse()));
    fireEvent.click(screen.getByRole("button", { name: "Open a.ts in the diff" }));
    expect(on).toHaveBeenCalledWith("a.ts", 12);
  });

  it("risk file with no focus line passes null; expand works", () => {
    const res = makeResponse();
    res.brief!.review_focus = [];
    const on = renderCard(fakeQuery(res));
    fireEvent.click(screen.getByRole("button", { name: "Open a.ts in the diff" }));
    expect(on).toHaveBeenCalledWith("a.ts", null);
    fireEvent.click(screen.getByRole("button", { name: "Race in cache" }));
    expect(screen.getByText("Two writers.")).toBeInTheDocument();
  });

  it("focus: ./a.ts resolves to a.ts; a file not in the diff shows a polite status and no call", () => {
    const on = renderCard(fakeQuery(makeResponse()));
    fireEvent.click(screen.getByRole("button", { name: "./a.ts:12 - check the lock" }));
    expect(on).toHaveBeenCalledWith("a.ts", 12);
    expect(screen.queryByText(brief.notInDiff)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "nope.ts:4 - outside" }));
    expect(on).toHaveBeenCalledTimes(1);
    const status = screen.getByText(brief.notInDiff);
    expect(status).toHaveAttribute("role", "status");
    expect(status).toHaveAttribute("aria-live", "polite");
  });

  it("empty lists show their labels", () => {
    const res = makeResponse();
    res.brief!.risks.risks = [];
    res.brief!.review_focus = [];
    renderCard(fakeQuery(res));
    expect(screen.getByText(brief.noRisks)).toBeInTheDocument();
    expect(screen.getByText(brief.focus.empty)).toBeInTheDocument();
  });

  it("stale: shows Outdated; Regenerate POSTs and replaces the data shown", async () => {
    fetchMock.mockImplementation(() => jsonResponse(makeResponse()));
    renderCard(fakeQuery(makeResponse({ stale: true })));
    expect(screen.getByText(/Outdated/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0]![1].method).toBe("POST");
  });

  it("POST error: alert with the server message and Retry, old summary still shown", async () => {
    fetchMock.mockImplementation(() =>
      jsonResponse({ error: { code: "upstream", message: "provider down" } }, 502),
    );
    renderCard(fakeQuery(makeResponse()));
    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("provider down");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.getByText("Adds caching to settings.")).toBeInTheDocument();
  });

  it("config error names Settings", async () => {
    fetchMock.mockImplementation(() =>
      jsonResponse({ error: { code: "config_error", message: "No API key" } }, 500),
    );
    renderCard(fakeQuery(undefined));
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Settings");
  });

  it("GET error without data: alert + Retry calls refetch", () => {
    const q = fakeQuery(undefined, { isError: true });
    renderCard(q);
    expect(screen.getByRole("alert")).toHaveTextContent(brief.error.load);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(q.refetch).toHaveBeenCalled();
  });

  it("plain text: HTML and URLs from the model render literally", () => {
    const res = makeResponse();
    res.brief!.summary = "<b>x</b> https://evil.example";
    renderCard(fakeQuery(res));
    expect(screen.getByText("<b>x</b> https://evil.example")).toBeInTheDocument();
    expect(document.querySelector("b")).toBeNull();
    expect(document.querySelector("a")).toBeNull();
  });
});
