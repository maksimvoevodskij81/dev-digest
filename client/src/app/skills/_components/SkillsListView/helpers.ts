import type { SkillListItem } from "@devdigest/shared/contracts/skills";

/** Case-insensitive filter by skill name. */
export function filterSkills(skills: SkillListItem[], search: string): SkillListItem[] {
  const q = search.trim().toLowerCase();
  if (!q) return skills;
  return skills.filter((sk) => sk.name.toLowerCase().includes(q));
}
