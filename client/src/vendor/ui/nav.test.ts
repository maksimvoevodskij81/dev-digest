import { describe, it, expect } from "vitest";
import { NAV } from "./nav";
import shell from "../../../messages/en/shell.json";

describe("sidebar", () => {
  it("has the Multi-Agent Review entry with a label (AC-6)", () => {
    const item = NAV.flatMap((g) => g.items).find((i) => i.key === "multi-agent");
    expect(item?.href).toBe("/repos/:repoId/multi-agent");
    expect((shell.nav as Record<string, string>)["multi-agent"]).toBe("Multi-Agent Review");
  });

  it("opens /agent-performance from the sidebar (AC-1)", () => {
    const item = NAV.flatMap((g) => g.items).find((i) => i.key === "agent-performance");
    expect(item?.href).toBe("/agent-performance");
    expect((shell.nav as Record<string, string>)["agent-performance"]).toBe("Agent Performance");
  });

  it("puts Multi-Agent Review, CI Runs and Agent Performance in the GLOBAL section (mentor review L07)", () => {
    const global = NAV.find((g) => g.section === "GLOBAL");
    // both cross-repo entries live in GLOBAL, not in WORKSPACE
    expect(global?.items.map((i) => i.key)).toEqual(["multi-agent", "ci-runs", "agent-performance"]);
  });
});
