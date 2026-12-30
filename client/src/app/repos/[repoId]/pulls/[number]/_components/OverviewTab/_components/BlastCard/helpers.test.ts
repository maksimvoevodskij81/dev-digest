import { describe, it, expect } from "vitest";
import { callerHref, callerLabel, isTestCaller } from "./helpers";

const data = { repo_full_name: "o/r", commit_sha: "abc123" };

describe("blast helpers", () => {
  it("callerLabel keeps the last folder, the file and the line", () => {
    // expected: a long path becomes short, a short one stays as it is
    expect(callerLabel({ file: "src/Shop.Api/Web/Controllers/CartController.cs", line: 42 })).toBe("Controllers/CartController.cs:42");
    expect(callerLabel({ file: "a.ts", line: 12 })).toBe("a.ts:12");
  });
  it("isTestCaller knows test folders and test files, and nothing else", () => {
    // expected: TypeScript and C# tests
    for (const file of ["src/a.test.ts", "src/a.spec.tsx", "server/test/a.ts", "e2e/lib/a.ts", "src/Shop.UnitTests/Fakes/Cart.cs", "src/Shop/CartTests.cs"]) {
      expect([file, isTestCaller({ file })]).toEqual([file, true]);
    }
    // expected: product code with a similar name is not a test
    for (const file of ["src/a.ts", "src/latest/a.ts", "src/Shop.Api/Contest.cs", "src/testing-guide.ts"]) {
      expect([file, isTestCaller({ file })]).toEqual([file, false]);
    }
  });
  it("callerHref points to the GitHub line at commit_sha", () => {
    expect(callerHref(data, { file: "src/a.ts", line: 12 })).toBe("https://github.com/o/r/blob/abc123/src/a.ts#L12");
  });
});
