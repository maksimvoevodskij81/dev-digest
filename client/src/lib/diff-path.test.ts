import { describe, it, expect } from "vitest";
import { normalizeDiffPath, resolveDiffPath } from "./diff-path";

describe("normalizeDiffPath", () => {
  it("removes exactly one leading ./ or /", () => {
    expect(normalizeDiffPath("./src/a.ts")).toBe("src/a.ts");
    expect(normalizeDiffPath("/src/a.ts")).toBe("src/a.ts");
    expect(normalizeDiffPath("src/a.ts")).toBe("src/a.ts");
    expect(normalizeDiffPath("././a.ts")).toBe("./a.ts");
    expect(normalizeDiffPath("//a.ts")).toBe("/a.ts");
  });
});

describe("resolveDiffPath", () => {
  const diff = ["src/a.ts", "README.md"];
  it("returns the actual diff path", () => {
    expect(resolveDiffPath("src/a.ts", diff)).toBe("src/a.ts");
    expect(resolveDiffPath("./src/a.ts", diff)).toBe("src/a.ts");
    expect(resolveDiffPath("/README.md", diff)).toBe("README.md");
  });
  it("returns null when nothing matches", () => {
    expect(resolveDiffPath("src/zzz.ts", diff)).toBeNull();
    expect(resolveDiffPath("a.ts", diff)).toBeNull();
    expect(resolveDiffPath("src/a.ts", [])).toBeNull();
  });
});
