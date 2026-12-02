import type { WebFetchClient } from '@devdigest/shared/contracts/web-fetch.js';
import { WEB_FETCH_MAX_BYTES, WEB_FETCH_TIMEOUT_MS } from '@devdigest/shared/contracts/web-fetch.js';
import { ValidationError } from '../../platform/errors.js';
import { fetchPublicUrl, BlockedHostError } from './public-fetch.js';

const PRIVATE_HOST = /^(localhost|127\.|0\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/;

/**
 * SSRF-guarded outbound HTTP adapter. The hostname regex is only a fast
 * pre-check; the real guard is `fetchPublicUrl` (connect-time address check,
 * manual redirects re-validated per hop).
 */
export class GuardedWebFetchClient implements WebFetchClient {
  async fetchText(url: string): Promise<string> {
    if (!url.startsWith('https://')) throw new ValidationError('Only HTTPS URLs are allowed');

    let hostname: string;
    try {
      hostname = new URL(url).hostname;
    } catch {
      throw new ValidationError('Invalid URL');
    }
    if (PRIVATE_HOST.test(hostname)) {
      throw new ValidationError('Private and local URLs are not allowed');
    }

    let res: Response;
    try {
      res = await fetchPublicUrl(url, AbortSignal.timeout(WEB_FETCH_TIMEOUT_MS));
    } catch (err: unknown) {
      if (err instanceof BlockedHostError) {
        throw new ValidationError('Private and local URLs are not allowed');
      }
      const msg = err instanceof Error ? err.message : 'Network error';
      throw new ValidationError(`Failed to fetch URL: ${msg}`);
    }

    if (!res.ok) {
      await res.body?.cancel();
      throw new ValidationError(`URL returned HTTP ${res.status}`);
    }
    if (!(res.headers.get('content-type') ?? '').startsWith('text/')) {
      await res.body?.cancel();
      throw new ValidationError('URL must return text content');
    }

    const reader = res.body?.getReader();
    if (!reader) throw new ValidationError('No response body');

    let total = 0;
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > WEB_FETCH_MAX_BYTES) {
        await reader.cancel();
        throw new ValidationError(`Response too large (max ${WEB_FETCH_MAX_BYTES} bytes)`);
      }
      chunks.push(value);
    }
    return new TextDecoder().decode(Buffer.concat(chunks));
  }
}
