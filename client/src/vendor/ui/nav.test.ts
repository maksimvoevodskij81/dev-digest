import { describe, it, expect } from "vitest";
import { NAV } from "./nav";
import shell from "../../../messages/en/shell.json";

describe("sidebar", () => {
  it("has the Multi-Agent Review entry with a label (AC-6)", () => {
    const item = NAV.flatMap((g) => g.items).find((i) => i.key === "multi-agent");
    expect(item?.href).toBe("/repos/:repoId/multi-agent");
    expect((shell.nav as Record<string, string>)["multi-agent"]).toBe("Multi-Agent Review");
  });
});
