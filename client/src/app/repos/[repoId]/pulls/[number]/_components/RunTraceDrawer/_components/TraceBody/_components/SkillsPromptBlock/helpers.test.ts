import { describe, it, expect } from "vitest";
import { splitSkillSections } from "./helpers";

describe("splitSkillSections", () => {
  it("splits on `### name (vN)` headers in order", () => {
    const text = "### secret-gate (v2)\nNo secrets.\n\n### lethal-trifecta (v1)\nRule B";
    expect(splitSkillSections(text)).toEqual([
      { title: "secret-gate (v2)", body: "No secrets." },
      { title: "lethal-trifecta (v1)", body: "Rule B" },
    ]);
  });

  it("keeps a ### heading inside a skill body as part of that skill", () => {
    const text = "### a (v1)\nintro\n### Example\nbad code";
    expect(splitSkillSections(text)).toEqual([{ title: "a (v1)", body: "intro\n### Example\nbad code" }]);
  });

  it("keeps leading text without a header as an untitled section", () => {
    expect(splitSkillSections("plain rules")).toEqual([{ title: null, body: "plain rules" }]);
    expect(splitSkillSections("\n\n### a (v3)\nx")).toEqual([{ title: "a (v3)", body: "x" }]);
  });
});
