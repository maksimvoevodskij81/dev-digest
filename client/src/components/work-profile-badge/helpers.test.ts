import { describe, it, expect } from "vitest";
import { remapText } from "./helpers";

describe("remapText", () => {
  // Remapped work run -> configured and effective pairs.
  it("returns configured and ran for a remapped work run", () => {
    expect(
      remapText({ profile: "work", provider: "anthropic", model: "m2", remappedFrom: { provider: "openrouter", model: "m1" } }),
    ).toEqual({ configured: "openrouter/m1", ran: "anthropic/m2" });
  });

  // No remap, personal, or old run -> null.
  it("returns null without a remap or outside the work profile", () => {
    expect(remapText({ profile: "work", provider: "a", model: "b" })).toBeNull();
    expect(remapText({ profile: "personal", remappedFrom: { provider: "x", model: "y" } })).toBeNull();
    expect(remapText({})).toBeNull();
  });
});
