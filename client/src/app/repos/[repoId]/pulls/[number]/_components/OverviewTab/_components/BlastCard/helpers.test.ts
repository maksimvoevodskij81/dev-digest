import { describe, it, expect } from "vitest";
import { callerHref, callerLabel } from "./helpers";

const data = { repo_full_name: "o/r", commit_sha: "abc123" };

describe("blast helpers", () => {
  it("callerLabel returns file:line", () => {
    expect(callerLabel({ file: "src/a.ts", line: 12 })).toBe("src/a.ts:12");
  });
  it("callerHref points to the GitHub line at commit_sha", () => {
    expect(callerHref(data, { file: "src/a.ts", line: 12 })).toBe("https://github.com/o/r/blob/abc123/src/a.ts#L12");
  });
});
