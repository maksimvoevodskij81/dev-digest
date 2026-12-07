import type { Convention } from "@devdigest/shared/contracts/conventions";

/** How many conventions are accepted (enables "Create skill" at ≥ 1). */
export function countAccepted(items: readonly Pick<Convention, "status">[] | undefined): number {
  return (items ?? []).filter((c) => c.status === "accepted").length;
}
