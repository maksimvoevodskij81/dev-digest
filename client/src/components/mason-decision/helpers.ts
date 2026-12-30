import type { MasonPrDecision } from "@devdigest/shared/contracts/mason";

/** A stable ref: an inline one would take the focus again on every rerender. */
export const focusOnMount = (el: HTMLElement | null) => el?.focus();

/** The `masonCommon.kind` key of an open item. A `gate_red` is "red" only when a GitHub check is; an old engine sends no cause. */
export function headingKind({ kind, cause }: { kind: string; cause?: string }): string {
  if (kind !== "gate_red" || cause === "ci_red") return kind;
  if (cause === "devdigest_critical") return "gate_red_critical";
  return cause?.startsWith("devdigest_") ? "gate_red_unchecked" : "gate_red_unknown";
}

/** Mason writes `plain words | plain words Details: full text`. A text without the mark is shown as it is. */
export function splitItemText(title: string): { lines: string[]; full: string | null } {
  const at = title.indexOf(" Details: ");
  if (at < 0) return { lines: [title], full: null };
  return { lines: title.slice(0, at).split(" | "), full: title.slice(at + " Details: ".length) };
}

/** Terminal command of a choice that has no button here; null when we do not know one. */
export function choiceCommand(choice: string, ticketKey: string, itemId: string): string | null {
  switch (choice) {
    case "reject-note":
      return `flow-engine approve ${itemId} --reject --note "<what is wrong>"`;
    case "approve-no-devdigest":
      return `flow-engine approve ${itemId} --no-devdigest`;
    case "answer-file":
      return `flow-engine answer-file ${ticketKey} <file>`;
    case "send-back":
      return `flow-engine send-back ${itemId} "<note>"`;
    case "triage":
      return `flow-engine triage ${itemId} F<n>=real|false_positive|unclear`;
    default:
      return null;
  }
}

export type PrStep = "review" | "waiting" | "changes" | "merge";

/** Where the PR stands, and the one next step to make big (null: nothing to do now). An old engine sends no `approval`: merge stays open there. */
export function prStep(d: MasonPrDecision): { step: PrStep; primary: "send-review" | "merge" | "finish" | "recheck" | null } {
  const state = d.approval?.state ?? "approved";
  if (state === "waiting") return { step: "waiting", primary: null };
  if (state === "changes") return { step: "changes", primary: "finish" };
  const step = state === "approved" ? "merge" : "review";
  // Mason wants more work first; a question that has its answer is no next step any more
  if (d.recommend === "finish" || (d.recommend === "recheck" && d.recheck.length === 0)) return { step, primary: d.recommend };
  return { step, primary: step === "merge" ? "merge" : "send-review" };
}
