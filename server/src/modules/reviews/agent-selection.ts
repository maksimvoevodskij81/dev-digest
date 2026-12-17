export type AgentSelection =
  | { ok: true; ids: string[] }
  | { ok: false; reason: 'empty' | 'too_many' | 'unknown' | 'duplicate'; detail?: string[] };

/** Pure check of a multi-agent pick: 1..max distinct ids, all known to the workspace. */
export function validateAgentSelection(ids: string[], known: Set<string>, max: number): AgentSelection {
  if (ids.length === 0) return { ok: false, reason: 'empty' };
  if (ids.length > max) return { ok: false, reason: 'too_many' };
  const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (duplicates.length) return { ok: false, reason: 'duplicate', detail: [...new Set(duplicates)] };
  const unknown = ids.filter((id) => !known.has(id));
  if (unknown.length) return { ok: false, reason: 'unknown', detail: unknown };
  return { ok: true, ids };
}
