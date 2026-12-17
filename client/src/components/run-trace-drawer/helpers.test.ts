import { describe, it, expect } from "vitest";
import { droppedFromLog } from "./helpers";

describe("droppedFromLog", () => {
  it("droppedFromLog parses title and reason", () => {
    const log = [
      { msg: 'grounding dropped "Null deref": line not in diff' },
      { msg: "Citation grounding: 0/1 passed" },
    ];
    expect(droppedFromLog(log)).toEqual([{ title: "Null deref", reason: "line not in diff" }]);
  });
});
