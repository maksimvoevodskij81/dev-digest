import { describe, expect, it } from "vitest";
import { activeKeyFor } from "./helpers";

describe("activeKeyFor: Mason", () => {
  it("highlights Inbox on the inbox page and Tickets on the board and ticket pages", () => {
    // expected: the inbox page highlights the Inbox item
    expect(activeKeyFor("/mason/inbox")).toBe("mason-inbox");
    // expected: the board highlights Tickets
    expect(activeKeyFor("/mason")).toBe("mason-tickets");
    // expected: a ticket page also highlights Tickets
    expect(activeKeyFor("/mason/tickets/TA-1")).toBe("mason-tickets");
  });
});
