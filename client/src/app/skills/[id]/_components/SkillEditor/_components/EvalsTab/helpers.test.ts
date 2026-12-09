import { describe, it, expect } from "vitest";
import { resolveHost } from "./helpers";

describe("resolveHost", () => {
  it("keeps a linked choice, falls back to the first, undefined when none", () => {
    // chosen agent is still linked -> kept
    expect(resolveHost("b", ["a", "b"])).toBe("b");
    // chosen agent was unlinked -> first linked
    expect(resolveHost("x", ["a", "b"])).toBe("a");
    // nothing chosen -> first linked
    expect(resolveHost(null, ["a"])).toBe("a");
    // no linked agents -> no host
    expect(resolveHost("a", [])).toBeUndefined();
  });
});
