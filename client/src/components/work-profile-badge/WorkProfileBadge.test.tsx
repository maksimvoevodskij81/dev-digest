import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import runs from "../../../messages/en/runs.json";
import { WorkProfileBadge, type WorkProfileRun } from ".";

afterEach(cleanup);

function renderBadge(p: WorkProfileRun) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ runs }}>
      <WorkProfileBadge {...p} />
    </NextIntlClientProvider>,
  );
}

describe("WorkProfileBadge", () => {
  // AC-24: plain work run -> label only, readable by screen readers.
  it("shows the label for a work run without remap", () => {
    renderBadge({ profile: "work", provider: "anthropic", model: "claude-sonnet-5-5" });
    expect(screen.getByText("Work profile")).toBeInTheDocument();
    expect(screen.getByLabelText("Work profile run")).toBeInTheDocument();
    expect(screen.queryByText(/configured/)).not.toBeInTheDocument();
  });

  // AC-22: remap is visible text and in the aria-label.
  it("shows configured -> ran for a remapped run", () => {
    renderBadge({
      profile: "work",
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      remappedFrom: { provider: "openrouter", model: "deepseek/deepseek-v4-flash" },
    });
    expect(
      screen.getByText("configured openrouter/deepseek/deepseek-v4-flash -> ran anthropic/claude-sonnet-5-5"),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(
        "Work profile run, configured openrouter/deepseek/deepseek-v4-flash, ran anthropic/claude-sonnet-5-5",
      ),
    ).toBeInTheDocument();
  });

  // AC-33: remapped personal run shows label, remap text and aria label.
  it("shows the personal label and remap for a remapped personal run", () => {
    renderBadge({
      profile: "personal",
      provider: "openrouter",
      model: "anthropic/claude-sonnet-5-5",
      remappedFrom: { provider: "anthropic", model: "claude-sonnet-5-5" },
    });
    expect(screen.getByText("Personal profile")).toBeInTheDocument();
    expect(
      screen.getByText("configured anthropic/claude-sonnet-5-5 -> ran openrouter/anthropic/claude-sonnet-5-5"),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(
        "Personal profile run, configured anthropic/claude-sonnet-5-5, ran openrouter/anthropic/claude-sonnet-5-5",
      ),
    ).toBeInTheDocument();
  });

  // AC-23 / EC-18: personal without remap and missing profile render nothing.
  it("renders nothing for personal without remap or missing profile", () => {
    const a = renderBadge({ profile: "personal", provider: "openai", model: "gpt" });
    expect(a.container).toBeEmptyDOMElement();
    const b = renderBadge({});
    expect(b.container).toBeEmptyDOMElement();
  });
});
