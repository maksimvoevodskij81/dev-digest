import { describe, it, expect } from "vitest";
import { NAV } from "./nav";
import shell from "../../../messages/en/shell.json";

describe("sidebar Mason section", () => {
  it("has Tickets (/mason) and Inbox (/mason/inbox) with labels from shell.json (AC-2)", () => {
    const section = NAV.find((g) => g.section === "MASON");
    // two items, no :repoId in the routes, keys match the shell.nav labels
    expect(section?.items.map((i) => [i.key, i.href])).toEqual([
      ["mason-tickets", "/mason"],
      ["mason-inbox", "/mason/inbox"],
    ]);
    expect((shell.nav as Record<string, string>)["mason-tickets"]).toBe("Tickets");
    expect((shell.nav as Record<string, string>)["mason-inbox"]).toBe("Inbox");
  });
});
