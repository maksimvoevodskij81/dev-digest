import { describe, it, expect } from "vitest";
import { safeHttpsUrl } from "./github-urls";

describe("github-urls", () => {
  it("safeHttpsUrl allows only https", () => {
    expect(safeHttpsUrl("https://github.com/a/b")).toBe("https://github.com/a/b");
    expect(safeHttpsUrl("http://github.com")).toBeNull();
    expect(safeHttpsUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpsUrl("nope")).toBeNull();
    expect(safeHttpsUrl(null)).toBeNull();
  });
});
