import { TABS, type SkillTab } from "./constants";

/** Resolve `?tab=` to a known tab (unknown/missing → config). */
export function resolveTab(raw: string | null | undefined): SkillTab {
  return TABS.find((t) => t.key === raw)?.key ?? "config";
}
