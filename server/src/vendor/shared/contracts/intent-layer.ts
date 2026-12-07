/**
 * Intent layer (L03 lab). A new file on purpose: existing contracts are never edited,
 * so the `review_intent` default model lives here instead of in `platform.ts`.
 * Import via `@devdigest/shared/contracts/intent-layer(.js)` - the shared barrel is untouched.
 * Identical copy lives in client/src/vendor/shared/contracts/intent-layer.ts.
 * Keep this file import-free: the client imports it as a VALUE.
 */

/** Default provider/model for the `review_intent` feature. A workspace override still wins. */
export const REVIEW_INTENT_DEFAULT_MODEL = {
  provider: 'openrouter',
  model: 'deepseek/deepseek-v4-flash',
} as const;
