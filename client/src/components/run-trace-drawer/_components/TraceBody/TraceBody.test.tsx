import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { RunTrace } from "@devdigest/shared";
import messages from "../../../../../messages/en/runs.json";
import prReview from "../../../../../messages/en/prReview.json";
import { TraceBody } from "./TraceBody";

afterEach(cleanup);

const SKILLS = "### secret-leakage-gate (v2)\nNever log secrets.\n\n### lethal-trifecta (v1)\nFlag untrusted input + private data + egress.";

const trace = (skills: string | null): RunTrace => ({
  config: { agent: "Security", version: "1", provider: "openai", model: "gpt-4.1", pr: 1, source: "local" },
  stats: { duration_ms: 1000, tokens_in: 10, tokens_out: 5, findings: 0, grounding: "0/0 passed" },
  prompt_assembly: { system: "You are a reviewer.", skills, memory: null, specs: null, user: "diff" },
  tool_calls: [],
  raw_output: "",
  memory_pulled: [],
  specs_read: [],
  log: [],
});

function renderBody(skills: string | null) {
  render(
    <NextIntlClientProvider locale="en" messages={{ runs: messages, prReview }}>
      <TraceBody trace={trace(skills)} findings={[]} />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByText("Prompt assembly"));
}

describe("TraceBody skills block", () => {
  it("shows a ≈token badge for the skills block only (ceil(len / 4))", () => {
    renderBody(SKILLS);
    const block = screen.getByTestId("skills-prompt-block");
    expect(within(block).getByText("Skills — enabled skill bodies")).toBeInTheDocument();
    expect(within(block).getByText(`≈${Math.ceil(SKILLS.length / 4)} tokens`)).toBeInTheDocument();
  });

  it("renders one sub-block per `### name (vN)` skill, in order", () => {
    renderBody(SKILLS);
    const block = screen.getByTestId("skills-prompt-block");
    const labels = within(block)
      .getAllByText(/\(v\d+\)$/)
      .map((el) => el.textContent);
    expect(labels).toEqual(["secret-leakage-gate (v2)", "lethal-trifecta (v1)"]);
  });

  it("renders no skills block when the run had no skills", () => {
    renderBody(null);
    expect(screen.queryByTestId("skills-prompt-block")).toBeNull();
    cleanup();
    renderBody("");
    expect(screen.queryByTestId("skills-prompt-block")).toBeNull();
  });
});

describe("TraceBody grounding block", () => {
  it("TraceBody lists dropped findings and kept/total text", () => {
    const tr = trace(null);
    tr.stats.grounding = "1/2 passed";
    tr.log = [
      { t: "0", kind: "info", msg: 'grounding dropped "Null deref": line not in diff' },
      { t: "1", kind: "result", msg: "Citation grounding: 1/2 passed" },
    ];
    render(
      <NextIntlClientProvider locale="en" messages={{ runs: messages, prReview }}>
        <TraceBody trace={tr} findings={[]} />
      </NextIntlClientProvider>,
    );
    const list = screen.getByTestId("grounding-dropped");
    expect(within(list).getByText('Dropped "Null deref": line not in diff')).toBeInTheDocument();
    expect(screen.getByText("Citation grounding: 1/2 passed")).toBeInTheDocument();
  });
});

describe("TraceBody work profile label", () => {
  function renderWith(config: Partial<RunTrace["config"]>) {
    const base = trace(null);
    render(
      <NextIntlClientProvider locale="en" messages={{ runs: messages, prReview }}>
        <TraceBody trace={{ ...base, config: { ...base.config, ...config } }} findings={[]} />
      </NextIntlClientProvider>,
    );
  }

  // AC-22/AC-24: work run with remap shows label + configured -> ran.
  it("shows 'Work profile' and the remap for a remapped work run", () => {
    renderWith({
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      profile: "work",
      remapped_from: { provider: "openrouter", model: "deepseek/deepseek-v4-flash" },
    });
    expect(screen.getByText("Work profile")).toBeInTheDocument();
    expect(
      screen.getByText("configured openrouter/deepseek/deepseek-v4-flash -> ran anthropic/claude-sonnet-5-5"),
    ).toBeInTheDocument();
  });

  // AC-33: a personal run remapped to OpenRouter shows the personal label and the remap.
  it("shows 'Personal profile' and the remap for a remapped personal run", () => {
    renderWith({
      provider: "openrouter",
      model: "anthropic/claude-sonnet-5-5",
      profile: "personal",
      remapped_from: { provider: "anthropic", model: "claude-sonnet-5-5" },
    });
    // expected: personal label plus "configured X -> ran Y"; never the work label
    expect(screen.getByText("Personal profile")).toBeInTheDocument();
    expect(screen.queryByText("Work profile")).not.toBeInTheDocument();
    expect(
      screen.getByText("configured anthropic/claude-sonnet-5-5 -> ran openrouter/anthropic/claude-sonnet-5-5"),
    ).toBeInTheDocument();
  });

  // AC-23: personal without remap shows nothing (no label, no row).
  it("shows nothing for a personal run without remap", () => {
    renderWith({ provider: "anthropic", model: "claude-sonnet-5-5", profile: "personal", remapped_from: null });
    // expected: neither label is rendered
    expect(screen.queryByText("Personal profile")).not.toBeInTheDocument();
    expect(screen.queryByText("Work profile")).not.toBeInTheDocument();
  });

  // AC-23 / EC-18: personal and old traces show nothing.
  it("shows no label for personal or old traces", () => {
    renderWith({ profile: "personal" });
    expect(screen.queryByText("Work profile")).not.toBeInTheDocument();
    cleanup();
    renderWith({});
    expect(screen.queryByText("Work profile")).not.toBeInTheDocument();
  });
});
