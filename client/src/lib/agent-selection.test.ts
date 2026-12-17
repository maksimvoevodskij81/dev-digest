import { describe, it, expect } from "vitest";
import { toggleAgent } from "./agent-selection";

describe("toggleAgent", () => {
  it("adds in selection order, removes, and ignores a sixth agent", () => {
    expect(toggleAgent(["b"], "a")).toEqual(["b", "a"]);
    expect(toggleAgent(["b", "a"], "b")).toEqual(["a"]);
    const five = ["1", "2", "3", "4", "5"];
    expect(toggleAgent(five, "6")).toEqual(five);
  });
});
