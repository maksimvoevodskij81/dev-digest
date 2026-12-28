import React from "react";
import type { FindingRecord } from "@devdigest/shared";
import { foldedIdsOf } from "./helpers";

/** The set of finding ids to fold under "Decided"; fixed per list mount, see foldedIdsOf. */
export function useFoldedIds(findings: Pick<FindingRecord, "id" | "accepted_at" | "dismissed_at">[]): Set<string> {
  const seen = React.useRef(new Set<string>());
  const folded = React.useRef(new Set<string>());
  return foldedIdsOf(findings, seen.current, folded.current);
}
