import { describe, it, expect } from "vitest";
import type { SkillListItem } from "@devdigest/shared/contracts/skills";
import { filterSkills } from "./helpers";

const mk = (name: string): SkillListItem => ({
  id: name,
  name,
  description: "",
  type: "custom",
  source: "manual",
  body: "x",
  enabled: true,
  version: 1,
  agent_count: 0,
});

describe("filterSkills", () => {
  it("matches the name case-insensitively and ignores blank queries", () => {
    const list = [mk("secret-gate"), mk("no-then-chains")];
    expect(filterSkills(list, "  ")).toHaveLength(2);
    expect(filterSkills(list, "SECRET").map((s) => s.name)).toEqual(["secret-gate"]);
  });
});
