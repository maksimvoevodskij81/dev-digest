import { describe, it, expect } from "vitest";
import { remapText } from "./helpers";

describe("remapText", () => {
  // Remapped work run -> configured and effective pairs.
  it("returns configured and ran for a remapped work run", () => {
    expect(
      remapText({ profile: "work", provider: "anthropic", model: "m2", remappedFrom: { provider: "openrouter", model: "m1" } }),
    ).toEqual({ configured: "openrouter/m1", ran: "anthropic/m2" });
  });

  // AC-33: a personal run with a remap gives the remap pair.
  it("returns the pair for a remapped personal run", () => {
    expect(
      remapText({ profile: "personal", provider: "openrouter", model: "anthropic/m", remappedFrom: { provider: "anthropic", model: "m" } }),
    ).toEqual({ configured: "anthropic/m", ran: "openrouter/anthropic/m" });
  });

  // No remap or old run -> null.
  it("returns null without a remap or without a profile", () => {
    expect(remapText({ profile: "work", provider: "a", model: "b" })).toBeNull();
    expect(remapText({ profile: "personal", provider: "a", model: "b" })).toBeNull();
    expect(remapText({ remappedFrom: { provider: "x", model: "y" } })).toBeNull();
    expect(remapText({})).toBeNull();
  });
});
