import { describe, expect, it } from "vitest";
import { parseComment, preview, toText } from "./helpers";

const text = (t: string) => ({ kind: "text", text: t });

describe("parseComment", () => {
  it("drops service comments, folds details and keeps the table inside", () => {
    const body =
      "<!-- bot-v2 -->\r\n\r\n### Needs a look\r\n\r\n**No open issues**\r\n\r\n<details>\r\n<summary><strong>What changed</strong></summary>\r\n\r\n| File | Text |\r\n| --- | --- |\r\n| `a.ts` | x |\r\n</details>\r\n\r\n<sub>Effort: Lite</sub>";
    // expected: verdict on top, one titled fold, the footer without its tag
    expect(parseComment(body)).toEqual([
      text("### Needs a look\n\n**No open issues**"),
      { kind: "details", title: "What changed", blocks: [text("| File | Text |\n| --- | --- |\n| `a.ts` | x |")] },
      text("Effort: Lite"),
    ]);
  });

  it("leaves code and unknown tags alone", () => {
    const body = "Use `<details>` and List<string>\n\n```html\n<details>\n<!-- keep -->\n</details>\n```\nend";
    // expected: nothing inside code is read as markup, generics are not eaten
    expect(parseComment(body)).toEqual([text(body)]);
  });

  it("keeps nested folds, and text of broken markup", () => {
    // expected: a fold inside a fold
    expect(parseComment("<details><summary>A</summary>one<details><summary>B</summary>two</details></details>")).toEqual([
      { kind: "details", title: "A", blocks: [text("one"), { kind: "details", title: "B", blocks: [text("two")] }] },
    ]);
    // expected: an unclosed comment hides nothing, a stray end tag is dropped
    expect(parseComment("a</details> b <!-- c")).toEqual([text("a b <!-- c")]);
  });

  it("survives hostile input without deep nesting and without losing text", () => {
    const blocks = parseComment("<details>".repeat(20_000) + "deep");
    // expected: the text is there, nesting stops at the limit
    expect(toText(blocks)).toContain("deep");
    expect(JSON.stringify(blocks).split('"details"').length - 1).toBe(4);
  });
});

describe("preview", () => {
  it("cuts at a paragraph, counts the rest and keeps later folds", () => {
    const fold = { kind: "details" as const, title: "T", blocks: [] };
    const { shown, hidden } = preview([{ kind: "text", text: `${"a".repeat(400)}\n\n${"b".repeat(400)}` }, fold]);
    // expected: the second paragraph is hidden whole, the fold is still offered
    expect(shown).toEqual([text("a".repeat(400)), fold]);
    expect(hidden).toBe(402);
  });
});
