import type { IconName } from "@devdigest/ui";

export type SkillTab = "config" | "preview" | "versioning";

/** Detail tabs — exactly Config · Preview · Versioning. Labels under `skills.detail.tabs`. */
export const TABS: readonly { key: SkillTab; icon: IconName }[] = [
  { key: "config", icon: "Settings" },
  { key: "preview", icon: "Eye" },
  { key: "versioning", icon: "History" },
];
