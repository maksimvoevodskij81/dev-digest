import type { Skill } from "@devdigest/shared";
import type { SkillUpdateInput } from "@devdigest/shared/contracts/skills";
import { cleanDraft, type SkillDraft } from "../../../../../../../components/skill-form";

/** Only the fields that differ from the saved skill (empty object = nothing to save). */
export function buildPatch(skill: Skill, draft: SkillDraft, enabled: boolean): SkillUpdateInput {
  const d = cleanDraft(draft);
  const patch: SkillUpdateInput = {};
  if (d.name !== skill.name) patch.name = d.name;
  if (d.description !== skill.description) patch.description = d.description;
  if (d.type !== skill.type) patch.type = d.type;
  if (d.body !== skill.body) patch.body = d.body;
  if (enabled !== skill.enabled) patch.enabled = enabled;
  return patch;
}
