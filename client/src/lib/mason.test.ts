import { describe, it, expect } from "vitest";
import type { MasonBoardItem } from "@devdigest/shared/contracts/mason";
import { ApiError } from "@/lib/api";
import { filterBoard, formatDuration, formatUsage, formatWhen, inReview, jiraIssueUrl, masonErrorKind, needsOwner, parseTicketKey, sortBoard, splitBoard, totalTokens } from "./mason";

const tok = { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 };
function item(key: string, openItems = 0, park: string | null = null): MasonBoardItem {
  return { key, kind: "feature", stage: "plan", park, openItems, tokens: tok, costUsd: 0.5 };
}

describe("mason helpers", () => {
  it("a PR sent to review comes back when a colleague wrote something that may need work", () => {
    const open = (...verdicts: string[]) => ({ decision: { approval: { state: "waiting", by: [] }, comments: verdicts.map((verdict) => ({ verdict })) } }) as never;
    expect(inReview(open())).toBe(true);
    expect(inReview(open("false_positive"))).toBe(true);
    expect(inReview(open("false_positive", "unclear"))).toBe(false);
  });

  it("needsOwner is true for open items or a park reason", () => {
    // open items or parked -> needs the owner; neither -> does not
    expect(needsOwner(item("A-1", 1))).toBe(true);
    // his colleagues have the PR now
    expect(needsOwner({ ...item("A-1", 1), reviewBy: [] })).toBe(false);
    expect(needsOwner(item("A-1", 0, "waiting"))).toBe(true);
    expect(needsOwner(item("A-1"))).toBe(false);
  });

  it("sortBoard puts needs-owner first, then by key, without mutating", () => {
    const input = [item("B-2"), item("D-4", 2), item("A-1"), item("C-3", 0, "x")];
    const keys = sortBoard(input).map((t) => t.key);
    // needs-owner C-3 and D-4 first (by key), then A-1 and B-2
    expect(keys).toEqual(["C-3", "D-4", "A-1", "B-2"]);
    // the input order is untouched
    expect(input.map((t) => t.key)).toEqual(["B-2", "D-4", "A-1", "C-3"]);
  });

  it("filterBoard keeps all or only needs-owner tickets", () => {
    const input = [item("A-1"), item("B-2", 1)];
    // "all" returns everything, "needs" only B-2
    expect(filterBoard(input, "all")).toHaveLength(2);
    expect(filterBoard(input, "needs").map((t) => t.key)).toEqual(["B-2"]);
  });

  it("formats money and tokens, with a dash for unknown", () => {
    // two decimals, dash for null
    expect(formatUsage(0.5)).toBe("≈ $0.50");
    // from ten dollars on cents say nothing
    expect(formatUsage(19.12)).toBe("≈ $19");
    expect(formatUsage(null)).toBe("-");
    // sum of the four counters, null stays null
    expect(totalTokens(tok)).toBe(10);
    expect(totalTokens(null)).toBeNull();
  });

  it("maps ApiError codes to an error kind", () => {
    const codes = [
      "MASON_NOT_INSTALLED",
      "MASON_HOME_MISSING",
      "MASON_TIMEOUT",
      "MASON_BAD_OUTPUT",
      "MASON_UNSUPPORTED_SCHEMA",
      "MASON_BUSY",
      "MASON_CLI_ERROR",
      "MASON_REFUSED",
      "not_found",
      "network_error",
    ];
    // every known code maps to itself
    for (const c of codes) expect(masonErrorKind(new ApiError("x", 500, c))).toBe(c);
    // unknown code, no code and a plain Error map to unknown
    expect(masonErrorKind(new ApiError("x", 500, "SOMETHING"))).toBe("unknown");
    expect(masonErrorKind(new ApiError("x", 500))).toBe("unknown");
    expect(masonErrorKind(new Error("x"))).toBe("unknown");
  });

  it("splitBoard puts done tickets on Archive and old-flow folders apart from other skipped ones", () => {
    const tickets = [item("A-1"), { ...item("D-1"), stage: "done" }, item("A-2")];
    const skipped = [
      { key: "OLD-1", reason: "old-flow" },
      { key: "BAD-1", reason: "no state.json" },
    ];
    const out = splitBoard({ tickets, skipped });
    // done only in archive, the rest in active, order kept
    expect(out.active.map((t) => t.key)).toEqual(["A-1", "A-2"]);
    expect(out.archive.map((t) => t.key)).toEqual(["D-1"]);
    // old-flow goes to archive side, every other reason stays a warning
    expect(out.oldFlow.map((k) => k.key)).toEqual(["OLD-1"]);
    expect(out.skipped.map((k) => k.key)).toEqual(["BAD-1"]);
    expect(splitBoard({ tickets: [], skipped: [] })).toEqual({ active: [], archive: [], closed: [], skipped: [], oldFlow: [] });
  });
});

describe("jiraIssueUrl and formatWhen", () => {
  it("builds a browse link only for an https base and a valid key", () => {
    expect(jiraIssueUrl("https://acme.example.net", "ABC-1")).toBe("https://acme.example.net/browse/ABC-1");
    expect(jiraIssueUrl("https://acme.example.net/jira/", "ABC-1")).toBe("https://acme.example.net/jira/browse/ABC-1");
    expect(jiraIssueUrl("http://acme.example.net", "ABC-1")).toBeNull();
    expect(jiraIssueUrl("javascript:alert(1)", "ABC-1")).toBeNull();
    expect(jiraIssueUrl("https://user:pw@acme.example.net", "ABC-1")).toBeNull();
    expect(jiraIssueUrl(null, "ABC-1")).toBeNull();
    expect(jiraIssueUrl("https://acme.example.net", "abc/../1")).toBeNull();
  });

  it("formats a date and leaves other text as it is", () => {
    expect(formatWhen("2026-12-26T09:55:00.000Z")).not.toContain("T09");
    expect(formatWhen("yesterday")).toBe("yesterday");
  });
});

describe("parseTicketKey", () => {
  it.each([
    ["ABC-12", "ABC-12"],
    ["  abc-12 ", "ABC-12"],
    ["https://acme.example.net/browse/ABC-12", "ABC-12"],
    ["https://acme.example.net/browse/ABC-12?focusedCommentId=5", "ABC-12"],
    ["https://acme.example.net/jira/software/boards/7?view=x&selectedIssue=ABC-12", "ABC-12"],
    ["ABC-", null],
    ["ABC-12x", null],
    ["fix ABC-12", null],
    ["https://acme.example.net/jira/boards/7", null],
    ["", null],
  ])("%s -> %s", (text, key) => {
    // only a whole key or a link to one ticket counts
    expect(parseTicketKey(text)).toBe(key);
  });

  it("splitBoard shows an archived ticket once, the last one first", () => {
    const closed = (key: string, at: string) => ({ key, stage: "refine", note: "x", at, canRestart: true });
    const out = splitBoard({
      tickets: [],
      skipped: [{ key: "A-1", reason: "closed by hand" }, { key: "B-1", reason: "no state.json" }],
      closed: [closed("A-1", "2026-12-01"), closed("A-2", "2026-12-02")],
    });
    expect(out.closed.map((c) => c.key)).toEqual(["A-2", "A-1"]);
    // not a "folder without a ticket" too
    expect(out.skipped.map((k) => k.key)).toEqual(["B-1"]);
  });
});

describe("formatDuration", () => {
  it.each([
    [-5, "0s"],
    [59_999, "59s"],
    [60_000, "1m 00s"],
    [3_599_000, "59m 59s"],
    [3_600_000, "1h 00m"],
    [90_000_000, "25h 00m"],
  ])("%i ms is %s", (ms, text) => {
    expect(formatDuration(ms)).toBe(text);
  });
});
