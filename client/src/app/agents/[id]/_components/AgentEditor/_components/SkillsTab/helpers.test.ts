import { describe, it, expect } from "vitest";
import type { Skill } from "@devdigest/shared";
import { buildRows, filterRows, linkedIdsFrom, moveBy, moveTo, toggleLink } from "./helpers";

const mk = (id: string, name = id): Skill => ({
  id,
  name,
  description: "",
  type: "custom",
  source: "manual",
  body: "x",
  enabled: true,
  version: 1,
});

describe("SkillsTab helpers", () => {
  it("orders links by `order` and drops unknown skills", () => {
    const links = [
      { agent_id: "a", skill_id: "b", order: 1 },
      { agent_id: "a", skill_id: "gone", order: 2 },
      { agent_id: "a", skill_id: "c", order: 0 },
    ];
    expect(linkedIdsFrom(links, [mk("b"), mk("c")])).toEqual(["c", "b"]);
  });

  it("puts linked rows first in link order, then unlinked alphabetically", () => {
    const skills = [mk("1", "zeta"), mk("2", "alpha"), mk("3", "mid"), mk("4", "beta")];
    const rows = buildRows(skills, ["3", "1"]);
    expect(rows.map((r) => [r.skill.name, r.position])).toEqual([
      ["mid", 1],
      ["zeta", 2],
      ["alpha", null],
      ["beta", null],
    ]);
  });

  it("filters rows by name", () => {
    const rows = buildRows([mk("1", "secret-gate"), mk("2", "no-then")], []);
    expect(filterRows(rows, "SECRET").map((r) => r.skill.id)).toEqual(["1"]);
  });

  it("links at the end and unlinks", () => {
    expect(toggleLink(["a"], "b", true)).toEqual(["a", "b"]);
    expect(toggleLink(["a", "b"], "a", false)).toEqual(["b"]);
    expect(toggleLink(["a"], "a", true)).toEqual(["a"]);
  });

  it("moves by one and stays put at the edges", () => {
    expect(moveBy(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(moveBy(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
    expect(moveBy(["a", "b"], "a", -1)).toEqual(["a", "b"]);
    expect(moveBy(["a", "b"], "b", 1)).toEqual(["a", "b"]);
  });

  it("moves to the target's position in both directions", () => {
    expect(moveTo(["a", "b", "c", "d"], "a", "c")).toEqual(["b", "c", "a", "d"]);
    expect(moveTo(["a", "b", "c", "d"], "d", "b")).toEqual(["a", "d", "b", "c"]);
    expect(moveTo(["a", "b"], "a", "x")).toEqual(["a", "b"]);
  });
});
