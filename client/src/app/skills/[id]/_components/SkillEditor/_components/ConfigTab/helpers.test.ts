import { describe, it, expect } from "vitest";
import type { Skill } from "@devdigest/shared";
import { buildPatch } from "./helpers";

const SKILL: Skill = {
  id: "sk1",
  name: "gate",
  description: "Use when…",
  type: "security",
  source: "manual",
  body: "# A",
  enabled: true,
  version: 3,
};
const draft = { name: SKILL.name, description: SKILL.description, type: SKILL.type, body: SKILL.body };

describe("buildPatch", () => {
  it("is empty when nothing changed", () => {
    expect(buildPatch(SKILL, draft, true)).toEqual({});
  });

  it("contains only the changed fields", () => {
    expect(buildPatch(SKILL, { ...draft, body: "# B" }, false)).toEqual({ body: "# B", enabled: false });
  });
});
