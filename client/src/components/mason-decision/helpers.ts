/** A stable ref: an inline one would take the focus again on every rerender. */
export const focusOnMount = (el: HTMLElement | null) => el?.focus();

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
