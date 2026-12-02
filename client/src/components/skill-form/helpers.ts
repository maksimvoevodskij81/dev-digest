import type { Skill, SkillType } from "@devdigest/shared";
import { SKILL_BODY_MAX, SkillName } from "@devdigest/shared/contracts/skills";

/** Editable skill fields (create, import preview, detail Config tab). */
export interface SkillDraft {
  name: string;
  description: string;
  type: SkillType;
  body: string;
}

export const EMPTY_DRAFT: SkillDraft = { name: "", description: "", type: "custom", body: "" };

/** i18n keys (under `skills.form`) of the problems in a draft. */
export interface DraftErrors {
  name?: "nameRequired" | "nameError";
  body?: "bodyRequired" | "bodyTooLong";
}

export function draftErrors(d: SkillDraft): DraftErrors {
  const errors: DraftErrors = {};
  if (!d.name.trim()) errors.name = "nameRequired";
  else if (!SkillName.safeParse(d.name).success) errors.name = "nameError";
  if (!d.body.trim()) errors.body = "bodyRequired";
  else if (d.body.length > SKILL_BODY_MAX) errors.body = "bodyTooLong";
  return errors;
}

export function isDraftValid(d: SkillDraft): boolean {
  return Object.keys(draftErrors(d)).length === 0;
}

export function toDraft(s: Pick<Skill, "name" | "description" | "type" | "body">): SkillDraft {
  return { name: s.name, description: s.description, type: s.type, body: s.body };
}

/** Trimmed payload for create/update. */
export function cleanDraft(d: SkillDraft): SkillDraft {
  return { ...d, name: d.name.trim(), description: d.description.trim() };
}
