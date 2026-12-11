import type { ReviewFocusItem, Risk } from '@devdigest/shared';
import type { BriefModelOutput } from '@devdigest/shared/contracts/brief-api.js';
import {
  BRIEF_ITEM_MAX_CHARS,
  BRIEF_MAX_FOCUS,
  BRIEF_MAX_RISKS,
  BRIEF_SUMMARY_MAX_CHARS,
} from './constants.js';
import { normalizeBriefPath } from './paths.js';
import type { FileHunks, GroundedBrief, GroundingIndex } from './types.js';

function clamp(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

function inRange(hunks: FileHunks, line: number): boolean {
  return hunks.ranges.some((r) => line >= r.start && line <= r.end);
}

/** Snap a line of a changed file into a hunk; keep it when there is nothing to snap to. */
function snapLine(hunks: FileHunks, line: number): number {
  if (inRange(hunks, line)) return line;
  if (hunks.firstNewStart === null) return line;
  return Math.max(1, hunks.firstNewStart);
}

/**
 * Pure grounding of model output: drop unknown paths (never rewrite), snap lines,
 * cap lists (capped items count as dropped) and clamp text.
 */
export function groundBrief(output: BriefModelOutput, index: GroundingIndex): GroundedBrief {
  const known = (path: string): boolean => index.changed.has(path) || index.blastFiles.has(path);

  let droppedRefs = 0;
  let droppedRisks = 0;
  const risks: Risk[] = [];
  for (const risk of output.risks) {
    const refs: string[] = [];
    for (const ref of risk.file_refs) {
      const path = normalizeBriefPath(ref);
      if (known(path)) refs.push(path);
      else droppedRefs++;
    }
    if (refs.length === 0) {
      droppedRisks++;
      continue;
    }
    risks.push({ ...risk, explanation: clamp(risk.explanation, BRIEF_ITEM_MAX_CHARS), file_refs: refs });
  }

  let droppedFocus = 0;
  const focus: ReviewFocusItem[] = [];
  for (const item of output.review_focus) {
    const file = normalizeBriefPath(item.file);
    const hunks = index.changed.get(file);
    if (!hunks && !index.blastFiles.has(file)) {
      droppedFocus++;
      continue;
    }
    focus.push({
      file,
      line: hunks ? snapLine(hunks, item.line) : item.line,
      reason: clamp(item.reason, BRIEF_ITEM_MAX_CHARS),
    });
  }

  droppedRisks += Math.max(0, risks.length - BRIEF_MAX_RISKS);
  droppedFocus += Math.max(0, focus.length - BRIEF_MAX_FOCUS);

  return {
    summary: clamp(output.summary, BRIEF_SUMMARY_MAX_CHARS),
    risks: risks.slice(0, BRIEF_MAX_RISKS),
    review_focus: focus.slice(0, BRIEF_MAX_FOCUS),
    dropped: { risk_file_refs: droppedRefs, risks: droppedRisks, review_focus: droppedFocus },
  };
}
