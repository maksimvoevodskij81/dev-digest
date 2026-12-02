import { describe, it, expect } from "vitest";
import { draftErrors, isDraftValid, cleanDraft, EMPTY_DRAFT } from "./helpers";

describe("skill draft validation", () => {
  it("requires a name and a body", () => {
    expect(draftErrors(EMPTY_DRAFT)).toEqual({ name: "nameRequired", body: "bodyRequired" });
  });

  it("rejects a non kebab-case name", () => {
    expect(draftErrors({ ...EMPTY_DRAFT, name: "Secret Gate", body: "x" }).name).toBe("nameError");
  });

  it("accepts a valid draft", () => {
    expect(isDraftValid({ ...EMPTY_DRAFT, name: "secret-gate", body: "# Rule" })).toBe(true);
  });

  it("trims name and description", () => {
    expect(cleanDraft({ ...EMPTY_DRAFT, name: " a-b ", description: " d " })).toMatchObject({ name: "a-b", description: "d" });
  });
});
