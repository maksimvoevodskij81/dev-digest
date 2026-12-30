export type Block = { kind: "text"; text: string } | { kind: "details"; title: string; blocks: Block[] };

/** Longer bot texts start folded, with a visible "show the rest" button. */
export const PREVIEW_CHARS = 600;
/** Deeper folds are shown inside their parent, so a hostile text cannot nest without end. */
const MAX_DEPTH = 4;

/* In order: fenced code, inline code, comment start, details, summary, tags that only change the look. */
const TOKEN =
  /(?<=^|\n)[ \t]{0,3}(`{3,}|~{3,})[^\n]*(?:\n[\s\S]*?(?:\n[ \t]{0,3}\1[`~]*[ \t]*(?=\n|$)|$)|$)|`[^`\n]+`|<!--|<details\b[^>\n]{0,200}>|<\/details>|<summary\b[^>\n]{0,200}>([\s\S]{0,500}?)<\/summary>|<\/?(?:sub|sup|strong|b|em|i|p|div|span|center|kbd|blockquote)(?: [^>\n]{0,200})?>|<br ?\/?>/gi;

const plain = (html: string) => html.replace(/<[^>\n]{0,200}>|\*\*|`/g, "").replace(/\s+/g, " ").trim();

/**
 * Splits a GitHub comment into Markdown text and `<details>` folds. No HTML is ever rendered:
 * the few tags bots use are turned into blocks or dropped, every other tag stays visible as text.
 */
export function parseComment(body: string): Block[] {
  const src = body.replace(/\r\n?/g, "\n");
  const root: Block[] = [];
  const stack: { title: string; blocks: Block[] }[] = [];
  let tooDeep = 0;
  const add = (text: string) => {
    if (!text) return;
    const to = stack.at(-1)?.blocks ?? root;
    const last = to.at(-1);
    if (last?.kind === "text") last.text += text;
    else to.push({ kind: "text", text });
  };

  const re = new RegExp(TOKEN);
  let at = 0;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    add(src.slice(at, m.index));
    at = re.lastIndex;
    const tag = m[0].toLowerCase();
    if (tag === "<!--") {
      const end = src.indexOf("-->", at);
      if (end < 0) {
        // Never closed: show the rest as it is.
        at = m.index;
        break;
      }
      at = re.lastIndex = end + 3;
    } else if (tag.startsWith("<details")) {
      if (stack.length >= MAX_DEPTH) tooDeep++;
      else {
        const fold = { kind: "details" as const, title: "", blocks: [] };
        (stack.at(-1)?.blocks ?? root).push(fold);
        stack.push(fold);
      }
    } else if (tag === "</details>") {
      if (tooDeep > 0) tooDeep--;
      else stack.pop();
    } else if (tag.startsWith("<summary")) {
      const fold = stack.at(-1);
      const title = plain(m[2] ?? "");
      if (fold && !fold.title && tooDeep === 0) fold.title = title;
      else add(`\n\n${title}\n\n`);
    } else if (tag.startsWith("<br")) add("\n");
    else if (!tag.startsWith("<")) add(m[0]);
  }
  add(src.slice(at));
  return tidy(root);
}

function tidy(blocks: Block[]): Block[] {
  return blocks.flatMap((b): Block[] => {
    if (b.kind === "details") return [{ ...b, blocks: tidy(b.blocks) }];
    const text = b.text.replace(/^(?:[ \t]*\n)+/, "").trimEnd();
    return text ? [{ kind: "text", text }] : [];
  });
}

/** The comment without its fold markup, for the translator. */
export function toText(blocks: Block[]): string {
  return blocks.map((b) => (b.kind === "text" ? b.text : [b.title, toText(b.blocks)].filter(Boolean).join("\n"))).join("\n\n");
}

/** Cuts long text outside the folds, at the end of a paragraph when there is one. Folds are one line and stay. */
export function preview(blocks: Block[]): { shown: Block[]; hidden: number } {
  let left = PREVIEW_CHARS;
  let hidden = 0;
  const shown = blocks.flatMap((b): Block[] => {
    if (b.kind === "details") return [b];
    if (b.text.length <= left) {
      left -= b.text.length;
      return [b];
    }
    const paragraph = b.text.lastIndexOf("\n\n", left);
    const cut = paragraph > left / 3 ? paragraph : left;
    hidden += b.text.length - cut;
    left = 0;
    return cut > 0 ? [{ kind: "text", text: b.text.slice(0, cut) }] : [];
  });
  return { shown, hidden };
}
