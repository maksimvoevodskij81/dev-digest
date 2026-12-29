/** A stable ref: an inline one would take the focus again on every rerender. */
export const focusOnMount = (el: HTMLElement | null) => el?.focus();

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
