/* Pure helpers of AddToSkillButton. */

/** New skill body: the current body, a blank line, then the added text (trimmed). */
export function appendToBody(body: string, text: string): string {
  const add = text.trim();
  return body ? `${body}\n\n${add}` : add;
}
