import { describe, it, expect } from "vitest";
import { canSubmit, currentDrafts, isNameValid, replaceDraft, toCreateBody } from "./helpers";

const SERVER = [{ name: "repo-conventions", description: "d", body: "# b", convention_ids: ["x"] }];

describe("CreateConventionSkillModal helpers", () => {
  it("currentDrafts prefers the user's edits for the mode and drops convention_ids", () => {
    expect(currentDrafts("single", {}, SERVER)).toEqual([{ name: "repo-conventions", description: "d", body: "# b" }]);
    const edited = [{ name: "mine", description: "", body: "x" }];
    expect(currentDrafts("single", { single: edited }, SERVER)).toBe(edited);
    expect(currentDrafts("per-category", { single: edited }, undefined)).toEqual([]);
  });

  it("replaceDraft is immutable", () => {
    const list = [{ name: "a", description: "", body: "x" }];
    const next = replaceDraft(list, 0, { name: "b", description: "", body: "x" });
    expect(next[0]!.name).toBe("b");
    expect(list[0]!.name).toBe("a");
  });

  it("isNameValid enforces kebab-case", () => {
    expect(isNameValid("repo-conventions-naming")).toBe(true);
    expect(isNameValid("Repo Conventions")).toBe(false);
    expect(isNameValid("trailing-")).toBe(false);
  });

  it("toCreateBody trims name/description but keeps the body", () => {
    expect(toCreateBody([{ name: " a-b ", description: " d ", body: " # b " }])).toEqual({
      skills: [{ name: "a-b", description: "d", body: " # b " }],
    });
  });

  it("canSubmit validates against the shared contract", () => {
    expect(canSubmit([{ name: "a-b", description: "", body: "# b" }])).toBe(true);
    expect(canSubmit([{ name: "a-b", description: "", body: "" }])).toBe(false);
    expect(canSubmit([])).toBe(false);
  });
});
