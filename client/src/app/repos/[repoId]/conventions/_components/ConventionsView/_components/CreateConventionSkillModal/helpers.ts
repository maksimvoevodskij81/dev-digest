import {
  ConventionSkillsCreate,
  type ConventionSkillDraft,
  type ConventionSkillMode,
} from "@devdigest/shared/contracts/conventions";
import { SKILL_NAME_RE } from "./constants";

/** The editable part of a draft. */
export type EditableDraft = Pick<ConventionSkillDraft, "name" | "description" | "body">;

/** Per-mode user edits; a mode without edits shows the server drafts. */
export type DraftEdits = Partial<Record<ConventionSkillMode, EditableDraft[]>>;

/** Drafts shown for a mode: the user's edits if any, otherwise the server's drafts. */
export function currentDrafts(
  mode: ConventionSkillMode,
  edits: DraftEdits,
  server: ConventionSkillDraft[] | undefined,
): EditableDraft[] {
  return edits[mode] ?? (server ?? []).map(({ name, description, body }) => ({ name, description, body }));
}

/** Replace the draft at `index` (immutable). */
export function replaceDraft(list: EditableDraft[], index: number, next: EditableDraft): EditableDraft[] {
  return list.map((d, i) => (i === index ? next : d));
}

export function isNameValid(name: string): boolean {
  return SKILL_NAME_RE.test(name.trim());
}

/** Request body for `POST /repos/:id/conventions/skills` (trimmed name/description). */
export function toCreateBody(drafts: EditableDraft[]): ConventionSkillsCreate {
  return {
    skills: drafts.map((d) => ({ name: d.name.trim(), description: d.description.trim(), body: d.body })),
  };
}

/** Whether the drafts pass the shared contract (kebab-case names, non-empty bodies, 1–20 skills). */
export function canSubmit(drafts: EditableDraft[]): boolean {
  return ConventionSkillsCreate.safeParse(toCreateBody(drafts)).success;
}
