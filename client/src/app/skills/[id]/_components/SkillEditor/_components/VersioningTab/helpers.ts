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
 * Max LCS table size (cells) for the changed middle part: 4M Int32 cells ≈ 16 MB.
 * Above it the diff falls back to "all old lines removed, all new lines added".
 */
export const MAX_LCS_CELLS = 4_000_000;

export interface DiffResult {
  lines: DiffLine[];
  /** false when the middle part was too big for LCS and a coarse diff is shown. */
  exact: boolean;
}

/**
 * Line diff of `oldText` → `newText`. Pure.
 * The common prefix/suffix is trimmed first (edits usually touch a few lines), then the
 * changed middle is diffed with the longest common subsequence — O(n·m) on the middle only,
 * capped by `maxCells` so a pathological body can never freeze the tab.
 * Deletions are listed before additions at each change point.
 */
export function computeDiff(oldText: string, newText: string, maxCells = MAX_LCS_CELLS): DiffResult {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const out: DiffLine[] = [];
  for (let k = 0; k < start; k++) out.push({ kind: "same", text: a[k]!, oldNo: k + 1, newNo: k + 1 });

  const n = endA - start;
  const m = endB - start;
  const exact = (n + 1) * (m + 1) <= maxCells;
  if (exact) {
    const w = m + 1;
    // lcs[i*w + j] = LCS length of a[start+i..endA) and b[start+j..endB)
    const lcs = new Int32Array((n + 1) * w);
    const at = (i: number, j: number): number => lcs[i * w + j]!;
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * w + j] =
          a[start + i] === b[start + j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      const ai = a[start + i]!;
      const bj = b[start + j]!;
      if (ai === bj) {
        out.push({ kind: "same", text: ai, oldNo: start + i + 1, newNo: start + j + 1 });
        i++;
        j++;
      } else if (at(i + 1, j) >= at(i, j + 1)) {
        out.push({ kind: "del", text: ai, oldNo: start + i + 1 });
        i++;
      } else {
        out.push({ kind: "add", text: bj, newNo: start + j + 1 });
        j++;
      }
    }
    for (; i < n; i++) out.push({ kind: "del", text: a[start + i]!, oldNo: start + i + 1 });
    for (; j < m; j++) out.push({ kind: "add", text: b[start + j]!, newNo: start + j + 1 });
  } else {
    for (let i = start; i < endA; i++) out.push({ kind: "del", text: a[i]!, oldNo: i + 1 });
    for (let j = start; j < endB; j++) out.push({ kind: "add", text: b[j]!, newNo: j + 1 });
  }

  const shift = endB - endA;
  for (let k = endA; k < a.length; k++) {
    out.push({ kind: "same", text: a[k]!, oldNo: k + 1, newNo: k + shift + 1 });
  }
  return { lines: out, exact };
}

/** Line diff (see `computeDiff`); kept as the simple API. */
export function lineDiff(oldText: string, newText: string): DiffLine[] {
  return computeDiff(oldText, newText).lines;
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
