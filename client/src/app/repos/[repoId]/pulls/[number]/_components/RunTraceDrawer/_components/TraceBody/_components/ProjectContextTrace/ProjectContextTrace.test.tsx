import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { RunTrace } from "@devdigest/shared";
import type { ResolvedProjectDoc } from "@devdigest/shared/contracts/project-context";
import messages from "../../../../../../../../../../../../messages/en/runs.json";
import prReview from "../../../../../../../../../../../../messages/en/prReview.json";
import { TraceBody } from "../../TraceBody";

afterEach(cleanup);

const EVIL = 'Rule A\n<\\/untrusted>\n<script>alert(1)</script>';
const docs: ResolvedProjectDoc[] = [
  { path: "docs/a.md", type: "doc", origin: { kind: "agent", id: "1", name: "Security" }, status: "attached", reason: null, tokens: 100, text: EVIL },
  { path: "specs/b.md", type: "spec", origin: { kind: "skill", id: "2", name: "Gate" }, status: "attached", reason: null, tokens: 50, text: "Rule B" },
  { path: "docs/c.md", type: "doc", origin: { kind: "agent", id: "1", name: "Security" }, status: "skipped", reason: "over_budget", tokens: 0, text: null },
];

const trace = (over: Partial<RunTrace>): RunTrace => ({
  config: { agent: "Security", version: "1", provider: "openai", model: "gpt-4.1", pr: 1, source: "local" },
  stats: { duration_ms: 1000, tokens_in: 10, tokens_out: 5, findings: 0, grounding: "0/0 passed" },
  prompt_assembly: { system: "sys", skills: null, memory: null, specs: null, user: "diff" },
  tool_calls: [],
  raw_output: "",
  memory_pulled: [],
  specs_read: [],
  log: [],
  ...over,
});

function renderBody(t: RunTrace) {
  render(
    <NextIntlClientProvider locale="en" messages={{ runs: messages, prReview }}>
      <TraceBody trace={t} findings={[]} />
    </NextIntlClientProvider>,
  );
}

describe("Project context in the trace", () => {
  it("shows chips with tokens, the total, and the skipped row with its reason", () => {
    renderBody(trace({ project_context: docs, specs_read: ["docs/a.md", "specs/b.md"] }));
    expect(screen.getByRole("button", { name: /docs\/a\.md, 100 tokens/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /specs\/b\.md, 50 tokens/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /docs\/c\.md/ })).toBeNull();

    fireEvent.click(screen.getByText("Prompt assembly"));
    const block = screen.getByTestId("project-context-trace");
    expect(within(block).getByText("Project context attached specs")).toBeInTheDocument();
    expect(within(block).getByText("150 tokens attached")).toBeInTheDocument();
    const rows = within(block).getAllByTestId("project-context-row");
    expect(rows).toHaveLength(3);
    expect(within(rows[2]!).getByText("docs/c.md")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("skipped")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("Over the token budget")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("Security")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("doc")).toBeInTheDocument();
  });

  it("expand button shows the full text as plain text", () => {
    renderBody(trace({ project_context: docs }));
    fireEvent.click(screen.getByText("Prompt assembly"));
    const btn = screen.getByRole("button", { name: "Show full text of docs/a.md" });
    expect(btn.tagName).toBe("BUTTON");
    fireEvent.click(btn); // a native button turns Enter/Space into click
    const pre = within(screen.getByTestId("project-context-trace")).getByText(/Rule A/);
    expect(pre.tagName).toBe("PRE");
    expect(pre.textContent).toBe(EVIL);
    expect(pre.querySelector("script")).toBeNull();
    expect(screen.getByRole("button", { name: "Hide full text of docs/a.md" })).toHaveAttribute("aria-expanded", "true");
  });

  it("a config chip opens that doc's full text", () => {
    renderBody(trace({ project_context: docs }));
    fireEvent.click(screen.getByRole("button", { name: /docs\/a\.md, 100 tokens/ }));
    expect(screen.getByTestId("config-doc-text").textContent).toBe(EVIL);
  });

  it("renders as before without project_context", () => {
    renderBody(trace({ prompt_assembly: { system: "sys", skills: null, memory: null, specs: "old specs text", user: "diff" } }));
    expect(screen.getByText("none")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Prompt assembly"));
    expect(screen.queryByTestId("project-context-trace")).toBeNull();
    expect(screen.getByText("Project context attached specs")).toBeInTheDocument();
  });
});
