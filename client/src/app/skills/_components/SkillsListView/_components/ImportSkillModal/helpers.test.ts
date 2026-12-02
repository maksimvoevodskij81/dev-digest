import { describe, it, expect } from "vitest";
import { bytesToBase64, checkImportFile } from "./helpers";

describe("import helpers", () => {
  it("encodes bytes as base64 (utf-8 safe)", () => {
    const bytes = new TextEncoder().encode("# Rule — ok");
    expect(atob(bytesToBase64(bytes))).toBe(String.fromCharCode(...bytes));
    expect(bytesToBase64(new TextEncoder().encode("hi"))).toBe("aGk=");
  });

  it("rejects files over 5 MB", () => {
    expect(checkImportFile({ size: 5 * 1024 * 1024 + 1 })).toBe("tooLarge");
    expect(checkImportFile({ size: 1024 })).toBeNull();
  });
});
