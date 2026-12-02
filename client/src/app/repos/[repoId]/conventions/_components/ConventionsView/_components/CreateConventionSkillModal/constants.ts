import type { ConventionSkillMode } from "@devdigest/shared/contracts/conventions";

/** Kebab-case skill name — mirrors `ConventionSkillsCreate` in the shared contract. */
export const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Mode switch options (D3): label keys live in messages/en/conventions.json → modal.*. */
export const MODES: { value: ConventionSkillMode; labelKey: "modeSingle" | "modePerCategory" }[] = [
  { value: "single", labelKey: "modeSingle" },
  { value: "per-category", labelKey: "modePerCategory" },
];

export const DEFAULT_MODE: ConventionSkillMode = "single";
