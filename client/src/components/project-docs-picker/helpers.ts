import {
  PROJECT_CONTEXT_BUDGET_TOKENS,
  PROJECT_DOC_MAX_BYTES,
  type AttachmentsView,
  type ProjectDoc,
} from "@devdigest/shared/contracts/project-context.js";

export interface PickerRow {
  path: string;
  /** null when the path is attached but not listed for this repo. */
  doc: ProjectDoc | null;
  attached: boolean;
  notInRepo: boolean;
  /** Over the size limit: cannot be newly attached. */
  tooLarge: boolean;
}

/** Case-insensitive substring match on the path. Blank query keeps everything. */
export function filterDocs<T extends { path: string }>(items: readonly T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  return q ? items.filter((i) => i.path.toLowerCase().includes(q)) : [...items];
}

/** Count, token sum and "any estimate" over the checked docs that are listed. */
export function selectionTotals(docs: readonly ProjectDoc[], checked: ReadonlySet<string>) {
  let count = 0;
  let tokens = 0;
  let hasEstimate = false;
  for (const d of docs) {
    if (!checked.has(d.path)) continue;
    count += 1;
    tokens += d.tokens;
    if (d.tokens_estimated) hasEstimate = true;
  }
  return { count, tokens, hasEstimate };
}

export function isOverBudget(tokens: number): boolean {
  return tokens > PROJECT_CONTEXT_BUDGET_TOKENS;
}

/** Listed docs (with their saved attached state) followed by attached paths that are not listed. */
export function mergeRows(docs: readonly ProjectDoc[], view: AttachmentsView | undefined): PickerRow[] {
  const attached = new Set(view?.paths ?? []);
  const rows: PickerRow[] = docs.map((doc) => ({
    path: doc.path,
    doc,
    attached: attached.has(doc.path),
    notInRepo: false,
    tooLarge: doc.size_bytes > PROJECT_DOC_MAX_BYTES,
  }));
  const listed = new Set(docs.map((d) => d.path));
  const orphans = new Set([...(view?.not_in_repo ?? []), ...[...attached].filter((p) => !listed.has(p))]);
  for (const path of orphans) {
    rows.push({ path, doc: null, attached: true, notInRepo: true, tooLarge: false });
  }
  return rows;
}

/** `paths` = checked ∩ listed; `detach` = only the not-listed paths the user chose to detach. */
export function buildSaveBody(
  repoId: string,
  docs: readonly ProjectDoc[],
  checked: ReadonlySet<string>,
  detach: ReadonlySet<string>,
) {
  return {
    repo_id: repoId,
    paths: docs.filter((d) => checked.has(d.path)).map((d) => d.path),
    detach: [...detach],
  };
}
