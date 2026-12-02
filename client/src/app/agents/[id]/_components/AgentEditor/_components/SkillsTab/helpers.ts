import type { AgentSkillLink, Skill } from "@devdigest/shared";

/** One row of the agent Skills tab. `position` is 1-based for linked rows. */
export interface SkillRowModel {
  skill: Skill;
  linked: boolean;
  position: number | null;
}

/** Linked skill ids in link order, dropping links to skills that no longer exist. */
export function linkedIdsFrom(links: AgentSkillLink[], skills: Pick<Skill, "id">[]): string[] {
  const known = new Set(skills.map((s) => s.id));
  return [...links]
    .sort((a, b) => a.order - b.order)
    .map((l) => l.skill_id)
    .filter((id) => known.has(id));
}

/** Linked rows first (link order), then unlinked rows alphabetically by name. */
export function buildRows(skills: Skill[], linkedIds: string[]): SkillRowModel[] {
  const byId = new Map(skills.map((s) => [s.id, s]));
  const linked: SkillRowModel[] = [];
  linkedIds.forEach((id, i) => {
    const skill = byId.get(id);
    if (skill) linked.push({ skill, linked: true, position: i + 1 });
  });
  const linkedSet = new Set(linkedIds);
  const unlinked = skills
    .filter((s) => !linkedSet.has(s.id))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((skill) => ({ skill, linked: false, position: null }));
  return [...linked, ...unlinked];
}

/** Case-insensitive filter by skill name. */
export function filterRows(rows: SkillRowModel[], query: string): SkillRowModel[] {
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((r) => r.skill.name.toLowerCase().includes(q));
}

/** Link (append at the end) or unlink a skill. */
export function toggleLink(ids: string[], id: string, on: boolean): string[] {
  if (on) return ids.includes(id) ? ids : [...ids, id];
  return ids.filter((x) => x !== id);
}

/** Move `id` by `delta` positions (keyboard reorder). Unchanged at the edges. */
export function moveBy(ids: string[], id: string, delta: number): string[] {
  const from = ids.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= ids.length) return ids;
  return moveTo(ids, id, ids[to]!);
}

/** Move `id` to the position currently held by `targetId` (drag & drop). */
export function moveTo(ids: string[], id: string, targetId: string): string[] {
  const from = ids.indexOf(id);
  const to = ids.indexOf(targetId);
  if (from < 0 || to < 0 || from === to) return ids;
  const next = [...ids];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}
