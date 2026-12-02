/**
 * Web fetch port for the intent layer (L03 lab). A new file on purpose: `adapters.ts`
 * is never edited, so the port lives here.
 * Import via `@devdigest/shared/contracts/web-fetch(.js)` - the shared barrel is untouched.
 * Identical copy lives in client/src/vendor/shared/contracts/web-fetch.ts.
 */

/** Max response size accepted by a WebFetchClient, in bytes. */
export const WEB_FETCH_MAX_BYTES = 100_000;

/** Request timeout for a WebFetchClient, in milliseconds. */
export const WEB_FETCH_TIMEOUT_MS = 10_000;

/** Fetches the text body of a public HTTPS URL. Implementations must guard against SSRF. */
export interface WebFetchClient {
  fetchText(url: string): Promise<string>;
}
