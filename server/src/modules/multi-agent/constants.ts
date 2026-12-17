/** Last N `done` local runs per agent used for the estimate (NC-3). */
export const ESTIMATE_SAMPLE = 10;
/** Title-token Jaccard threshold for "similar" findings (NC-2). */
export const TITLE_JACCARD_MIN = 0.3;
/** Only these kinds are grouped; `null`/undefined counts as `finding` (NC-7). */
export const GROUPABLE_KINDS: ReadonlyArray<string> = ['finding'];
