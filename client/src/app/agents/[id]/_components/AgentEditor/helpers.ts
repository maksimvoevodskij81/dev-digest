import { TABS, type EditorTab } from "./constants";

/** Resolve `?tab=` to a known editor tab (unknown/missing → config). */
export function resolveEditorTab(raw: string | null | undefined): EditorTab["key"] {
  return TABS.find((t) => t.key === raw)?.key ?? "config";
}
