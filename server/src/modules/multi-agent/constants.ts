/** Last N `done` local runs per agent used for the estimate (NC-3). */
export const ESTIMATE_SAMPLE = 10;
/** Share of a title's words found in the other finding (NC-2); measured on three real sets, not guessed. */
export const TITLE_SHARE_MIN = 0.55;
/** Only these kinds are grouped; `null`/undefined counts as `finding` (NC-7). */
export const GROUPABLE_KINDS: ReadonlyArray<string> = ['finding'];
