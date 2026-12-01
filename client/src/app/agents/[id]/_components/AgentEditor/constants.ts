import type { IconName } from "@devdigest/ui";

/** Editor tab descriptor. `labelKey` resolves under the `agents` namespace. */
export interface EditorTab {
  key: "config" | "skills";
  labelKey: string;
  icon: IconName;
}

/** Editor tabs — exactly Config · Skills (L02). */
export const TABS: readonly EditorTab[] = [
  { key: "config", labelKey: "editor.tabs.config", icon: "Settings" },
  { key: "skills", labelKey: "editor.tabs.skills", icon: "Sparkles" },
];

/** Resolve `?tab=` to a known editor tab (unknown/missing → config). */
export function resolveEditorTab(raw: string | null | undefined): EditorTab["key"] {
  return TABS.find((t) => t.key === raw)?.key ?? "config";
}
