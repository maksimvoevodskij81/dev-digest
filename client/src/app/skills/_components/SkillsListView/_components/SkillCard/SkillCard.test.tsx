import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { SkillListItem } from "@devdigest/shared/contracts/skills";
import messages from "../../../../../../../messages/en/skills.json";
import { SkillCard } from "./SkillCard";

afterEach(cleanup);

const SKILL: SkillListItem = {
  id: "sk1",
  name: "secret-leakage-gate",
  description: "Use when the diff touches config or env files.",
  type: "security",
  source: "imported_url",
  body: "# Rule",
  enabled: true,
  version: 2,
  agent_count: 3,
};

function setup(skill: SkillListItem = SKILL) {
  const handlers = { onOpen: vi.fn(), onToggle: vi.fn(), onDelete: vi.fn() };
  render(
    <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
      <SkillCard skill={skill} {...handlers} />
    </NextIntlClientProvider>,
  );
  return handlers;
}

describe("SkillCard", () => {
  it("renders name, type, description, version, agent count and source label", () => {
    setup();
    expect(screen.getByText("secret-leakage-gate")).toBeInTheDocument();
    expect(screen.getByText("security")).toBeInTheDocument();
    expect(screen.getByText("Use when the diff touches config or env files.")).toBeInTheDocument();
    expect(screen.getByText("v2")).toBeInTheDocument();
    expect(screen.getByText("3 agents")).toBeInTheDocument();
    expect(screen.getByText("Imported")).toBeInTheDocument();
  });

  it("uses singular agent count and the manual label", () => {
    setup({ ...SKILL, agent_count: 1, source: "manual" });
    expect(screen.getByText("1 agent")).toBeInTheDocument();
    expect(screen.getByText("Manual")).toBeInTheDocument();
  });

  it("opens on click anywhere on the card", () => {
    const h = setup();
    fireEvent.click(screen.getByTestId("skill-card"));
    expect(h.onOpen).toHaveBeenCalledTimes(1);
  });

  it("is keyboard-accessible: the name is a real button, no nested interactive role", () => {
    const h = setup();
    const open = screen.getByRole("button", { name: "secret-leakage-gate" });
    fireEvent.click(open);
    expect(h.onOpen).toHaveBeenCalledTimes(1); // once — no double fire via the card
    expect(screen.getByTestId("skill-card")).not.toHaveAttribute("role");
    expect(screen.getByTestId("skill-card")).not.toHaveAttribute("tabindex");
  });

  it("toggles enabled without opening the card", () => {
    const h = setup();
    fireEvent.click(screen.getByRole("switch", { name: "Enable skill secret-leakage-gate" }));
    expect(h.onToggle).toHaveBeenCalledWith(false);
    expect(h.onOpen).not.toHaveBeenCalled();
  });

  it("asks to delete without opening the card", () => {
    const h = setup();
    fireEvent.click(screen.getByRole("button", { name: "Delete skill secret-leakage-gate" }));
    expect(h.onDelete).toHaveBeenCalledTimes(1);
    expect(h.onOpen).not.toHaveBeenCalled();
  });
});
