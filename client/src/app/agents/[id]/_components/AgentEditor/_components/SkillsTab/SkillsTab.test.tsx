import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AgentSkillLink, Skill } from "@devdigest/shared";
import agentsMessages from "../../../../../../../../messages/en/agents.json";
import skillsMessages from "../../../../../../../../messages/en/skills.json";

const mutate = vi.fn();
const mk = (id: string, name: string, over: Partial<Skill> = {}): Skill => ({
  id,
  name,
  description: "",
  type: "security",
  source: "manual",
  body: "x",
  enabled: true,
  version: 1,
  ...over,
});
const SKILLS: Skill[] = [
  mk("s1", "pr-quality-rubric", { type: "rubric" }),
  mk("s2", "secret-leakage-gate"),
  mk("s3", "lethal-trifecta"),
  mk("s4", "phantom-api-gate", { enabled: false }),
  mk("s5", "no-then-chains", { type: "convention" }),
];
// Linked: s3 first, then s1 (order field), s2 last.
const LINKS: AgentSkillLink[] = [
  { agent_id: "ag1", skill_id: "s1", order: 1 },
  { agent_id: "ag1", skill_id: "s3", order: 0 },
  { agent_id: "ag1", skill_id: "s2", order: 2 },
];

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../../../../../../../lib/hooks/skills", () => ({
  useSkills: () => ({ data: SKILLS, isLoading: false, isError: false }),
  useAgentSkillLinks: () => ({ data: LINKS, isLoading: false, isError: false }),
  useSetAgentSkills: () => ({ mutate, isPending: false }),
}));

import { SkillsTab } from "./SkillsTab";

afterEach(() => {
  cleanup();
  mutate.mockReset();
});

function renderTab() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ agents: agentsMessages, skills: skillsMessages }}>
      <SkillsTab agentId="ag1" />
    </NextIntlClientProvider>,
  );
}

const rowIds = () => screen.getAllByTestId(/^skill-row-/).map((el) => el.dataset.testid!.replace("skill-row-", ""));
const row = (id: string) => screen.getByTestId(`skill-row-${id}`);
const sent = () => mutate.mock.calls[0]![0].skill_ids as string[];
const dt = () => ({ dataTransfer: { setData: vi.fn(), getData: vi.fn(), effectAllowed: "" } });

describe("Agent SkillsTab", () => {
  it("shows the header badge and hint", () => {
    renderTab();
    expect(screen.getByText("3 of 5 enabled")).toBeInTheDocument();
    expect(screen.getByText(/Drag to reorder/)).toBeInTheDocument();
  });

  it("lists linked skills first in link order, then unlinked alphabetically", () => {
    renderTab();
    expect(rowIds()).toEqual(["s3", "s1", "s2", "s5", "s4"]);
  });

  it("dims a globally disabled skill and labels it", () => {
    renderTab();
    expect(row("s4")).toHaveTextContent("disabled");
    expect(row("s1")).not.toHaveTextContent("disabled");
  });

  it("filters rows by name", () => {
    renderTab();
    fireEvent.change(screen.getByPlaceholderText("Filter skills…"), { target: { value: "GATE" } });
    expect(rowIds()).toEqual(["s2", "s4"]);
  });

  it("toggling an unlinked skill links it at the end of the set", () => {
    renderTab();
    fireEvent.click(screen.getByRole("switch", { name: "Link no-then-chains to this agent" }));
    expect(sent()).toEqual(["s3", "s1", "s2", "s5"]);
  });

  it("toggling a linked skill unlinks it", () => {
    renderTab();
    fireEvent.click(screen.getByRole("switch", { name: "Link pr-quality-rubric to this agent" }));
    expect(sent()).toEqual(["s3", "s2"]);
  });

  it("makes only linked rows draggable", () => {
    renderTab();
    expect(row("s3")).toHaveAttribute("draggable", "true");
    expect(row("s2")).toHaveAttribute("draggable", "true");
    expect(row("s5")).toHaveAttribute("draggable", "false");
    expect(row("s4")).toHaveAttribute("draggable", "false");
  });

  it("drag & drop between linked rows sends the new order", () => {
    renderTab();
    fireEvent.dragStart(row("s2"), dt());
    fireEvent.dragOver(row("s3"), dt());
    fireEvent.drop(row("s3"), dt());
    expect(sent()).toEqual(["s2", "s3", "s1"]);
  });

  it("ignores drags that start on or drop onto unlinked rows", () => {
    renderTab();
    fireEvent.dragStart(row("s5"), dt());
    fireEvent.drop(row("s3"), dt());
    fireEvent.dragStart(row("s1"), dt());
    fireEvent.drop(row("s5"), dt());
    expect(mutate).not.toHaveBeenCalled();
  });

  it("Alt+ArrowUp / Alt+ArrowDown on a focused linked row reorders it", () => {
    renderTab();
    row("s1").focus();
    fireEvent.keyDown(row("s1"), { key: "ArrowUp", altKey: true });
    expect(sent()).toEqual(["s1", "s3", "s2"]);
    mutate.mockReset();
    fireEvent.keyDown(row("s1"), { key: "ArrowDown", altKey: true });
    expect(sent()).toEqual(["s3", "s2", "s1"]);
  });

  it("does nothing on plain arrows, at the edges, or on unlinked rows", () => {
    renderTab();
    fireEvent.keyDown(row("s1"), { key: "ArrowUp" });
    fireEvent.keyDown(row("s3"), { key: "ArrowUp", altKey: true });
    fireEvent.keyDown(row("s5"), { key: "ArrowUp", altKey: true });
    expect(mutate).not.toHaveBeenCalled();
  });
});
