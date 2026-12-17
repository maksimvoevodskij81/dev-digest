import { MULTI_AGENT_MAX_AGENTS } from "@devdigest/shared/contracts/multi-agent";

/** Toggle an id in a multi-agent pick; keeps selection order, ignores adds above the max. */
export function toggleAgent(ids: string[], id: string): string[] {
  if (ids.includes(id)) return ids.filter((x) => x !== id);
  return ids.length >= MULTI_AGENT_MAX_AGENTS ? ids : [...ids, id];
}
