import type { IconName } from "@devdigest/ui";

export type SkillTab = "config" | "preview" | "versioning" | "evals";

/** Detail tabs — Config · Preview · Versioning · Evals. Labels under `skills.detail.tabs`. */
export const TABS: readonly { key: SkillTab; icon: IconName }[] = [
  { key: "config", icon: "Settings" },
  { key: "preview", icon: "Eye" },
  { key: "versioning", icon: "History" },
  { key: "evals", icon: "Play" },
];
