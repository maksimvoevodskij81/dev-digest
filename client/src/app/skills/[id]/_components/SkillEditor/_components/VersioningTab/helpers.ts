/** One line of a line diff. `del` = only in the old text, `add` = only in the new text. */
export interface DiffLine {
  kind: "same" | "add" | "del";
  text: string;
  /** 1-based line number in the old text (same/del). */
  oldNo?: number;
  /** 1-based line number in the new text (same/add). */
  newNo?: number;
}

function splitLines(text: string): string[] {
  return text === "" ? [] : text.split(/\r?\n/);
}

/**
 * Line diff of `oldText` → `newText` via the longest common subsequence.
 * Pure; O(n·m) time and memory — fine for skill bodies (≤ 50 000 chars).
 * Deletions are listed before additions at each change point.
 */
export function lineDiff(oldText: string, newText: string): DiffLine[] {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  const n = a.length;
  const m = b.length;
  const w = m + 1;
  // lcs[i*w + j] = LCS length of a[i..] and b[j..]
  const lcs = new Int32Array((n + 1) * w);
  const at = (i: number, j: number): number => lcs[i * w + j]!;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] =
        a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    const ai = a[i]!;
    const bj = b[j]!;
    if (ai === bj) {
      out.push({ kind: "same", text: ai, oldNo: i + 1, newNo: j + 1 });
      i++;
      j++;
    } else if (at(i + 1, j) >= at(i, j + 1)) {
      out.push({ kind: "del", text: ai, oldNo: i + 1 });
      i++;
    } else {
      out.push({ kind: "add", text: bj, newNo: j + 1 });
      j++;
    }
  }
  for (; i < n; i++) out.push({ kind: "del", text: a[i]!, oldNo: i + 1 });
  for (; j < m; j++) out.push({ kind: "add", text: b[j]!, newNo: j + 1 });
  return out;
}

/** Number of added / removed lines in a diff. */
export function diffStats(lines: DiffLine[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const l of lines) {
    if (l.kind === "add") added++;
    else if (l.kind === "del") removed++;
  }
  return { added, removed };
}
