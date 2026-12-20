import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { ReviewRecord } from "@devdigest/shared";
import { countedFindings, decisionOf, isExternal, isHiddenDeleted, safeCommentUrl, sourceOf } from "./external-findings";

const flags = (deleted: boolean) => ({ edited: false, outdated: false, deleted_on_github: deleted, body_cut: false });

describe("sourceOf / isExternal", () => {
  it("treats a missing source as devdigest", () => {
    // old rows have no source field
    expect(sourceOf({})).toBe("devdigest");
    expect(sourceOf({ source: null })).toBe("devdigest");
    expect(isExternal({})).toBe(false);
    // a named source is external
    expect(sourceOf({ source: "copilot" })).toBe("copilot");
    expect(isExternal({ source: "copilot" })).toBe(true);
  });
});

describe("safeCommentUrl", () => {
  it("rejects unsafe or look-alike urls", () => {
    // each of these must not become a link
    expect(safeCommentUrl("javascript:alert(1)")).toBeNull();
    expect(safeCommentUrl("http://github.com/x")).toBeNull();
    expect(safeCommentUrl("https://github.com.evil.io/x")).toBeNull();
    expect(safeCommentUrl("https://github.com@evil.io/x")).toBeNull();
    expect(safeCommentUrl(null)).toBeNull();
    expect(safeCommentUrl("")).toBeNull();
  });
  it("keeps a real github comment url", () => {
    const u = "https://github.com/o/r/pull/1#discussion_r5";
    // returned unchanged
    expect(safeCommentUrl(u)).toBe(u);
  });
});

describe("decisionOf / isHiddenDeleted", () => {
  const base = { accepted_at: null, dismissed_at: null };
  it("hides only undecided deleted findings", () => {
    // deleted and undecided -> hidden
    expect(isHiddenDeleted({ ...base, flags: flags(true) })).toBe(true);
    // deleted but accepted or dismissed -> still visible
    expect(isHiddenDeleted({ ...base, accepted_at: "x", flags: flags(true) })).toBe(false);
    expect(isHiddenDeleted({ ...base, dismissed_at: "x", flags: flags(true) })).toBe(false);
    // not deleted, or no flags
    expect(isHiddenDeleted({ ...base, flags: flags(false) })).toBe(false);
    expect(isHiddenDeleted(base)).toBe(false);
    expect(decisionOf({ ...base, dismissed_at: "x" })).toBe("dismissed");
  });
});

describe("externalFindings.json", () => {
  it("has braces only in simple placeholders", () => {
    const raw = readFileSync("messages/en/externalFindings.json", "utf8");
    // every { must open a plain {name} placeholder (client/INSIGHTS.md ICU rule)
    const strings = [...raw.matchAll(/"[^"]*"\s*:\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
    for (const s of strings) {
      expect(s!.replace(/\{[a-z]+\}/g, "")).not.toMatch(/[{}]/);
    }
  });
});

describe("countedFindings", () => {
  const f = (id: string, over = {}) => ({ id, accepted_at: null, dismissed_at: null, flags: null, ...over });
  const rev = (id: string, over: object, findings: unknown[]) =>
    ({ id, kind: "review", agent_id: "a1", created_at: "2026-12-01T00:00:00Z", findings, ...over }) as unknown as ReviewRecord;

  it("counts only the newest run per agent and skips undecided deleted comments", () => {
    const out = countedFindings([
      rev("old", { created_at: "2026-12-01T00:00:00Z" }, [f("o1"), f("o2")]),
      rev("new", { created_at: "2026-12-02T00:00:00Z" }, [f("n1")]),
      rev("other", { agent_id: "a2" }, [f("x1")]),
      rev("cp", { source: "copilot", agent_id: null }, [f("c1"), f("c2", { flags: { deleted_on_github: true } }), f("c3", { flags: { deleted_on_github: true }, dismissed_at: "t" })]),
    ]);
    // old run of a1 is history; c2 is deleted and undecided (hidden); c3 was decided (kept)
    expect(out.map((x) => x.id).sort()).toEqual(["c1", "c3", "n1", "x1"]);
  });
});
