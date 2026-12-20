import { describe, it, expect } from "vitest";
import { NAV } from "./nav";
import shell from "../../../messages/en/shell.json";

describe("sidebar Mason entry", () => {
  it("has a MASON section with one item linking to /mason (AC-1)", () => {
    const section = NAV.find((g) => g.section === "MASON");
    // one item, no :repoId in the route, key matches the shell.nav label
    expect(section?.items).toHaveLength(1);
    expect(section?.items[0]?.href).toBe("/mason");
    expect(section?.items[0]?.key).toBe("mason");
    expect((shell.nav as Record<string, string>)["mason"]).toBe("Mason");
  });
});
