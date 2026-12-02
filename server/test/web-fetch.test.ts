import { describe, it, expect, vi, beforeEach } from 'vitest';

const fetchPublicUrl = vi.hoisted(() => vi.fn());
vi.mock('../src/adapters/http/public-fetch.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/adapters/http/public-fetch.js')>();
  return { ...actual, fetchPublicUrl };
});

import { GuardedWebFetchClient } from '../src/adapters/http/web-fetch.js';
import { BlockedHostError } from '../src/adapters/http/public-fetch.js';
import { ValidationError } from '../src/platform/errors.js';
import { WEB_FETCH_MAX_BYTES } from '@devdigest/shared/contracts/web-fetch.js';

const client = new GuardedWebFetchClient();

function textResponse(body: string | Uint8Array, init: ResponseInit = {}): Response {
  return new Response(body as BodyInit, {
    status: 200,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
    ...init,
  });
}

beforeEach(() => {
  fetchPublicUrl.mockReset();
});

describe('GuardedWebFetchClient.fetchText', () => {
  it('rejects non-https URLs before fetching', async () => {
    // Protects HTTPS-only: plain http never reaches the network layer.
    await expect(client.fetchText('http://example.com/a')).rejects.toBeInstanceOf(ValidationError);
    expect(fetchPublicUrl).not.toHaveBeenCalled();
  });

  it.each(['https://localhost/a', 'https://127.0.0.1/a', 'https://10.0.0.1/a', 'https://192.168.1.2/a', 'https://169.254.169.254/'])(
    'rejects private host %s via the pre-check',
    async (url) => {
      // Protects the fast pre-check: private hosts become ValidationError without fetching.
      await expect(client.fetchText(url)).rejects.toBeInstanceOf(ValidationError);
      expect(fetchPublicUrl).not.toHaveBeenCalled();
    },
  );

  it('rejects an unparseable https URL', async () => {
    // Protects malformed input handling: ValidationError, not a TypeError leak.
    await expect(client.fetchText('https://')).rejects.toBeInstanceOf(ValidationError);
  });

  it('maps BlockedHostError from the guard (e.g. redirect/DNS) to ValidationError', async () => {
    // Protects the real guard path: a blocked hop surfaces as a 422-style ValidationError.
    fetchPublicUrl.mockRejectedValue(new BlockedHostError('evil.example'));
    await expect(client.fetchText('https://evil.example/')).rejects.toThrow(/Private and local/);
  });

  it('wraps other network errors in ValidationError', async () => {
    // Protects error mapping: transport failures do not leak raw errors.
    fetchPublicUrl.mockRejectedValue(new Error('ECONNRESET'));
    await expect(client.fetchText('https://example.com/')).rejects.toThrow(/Failed to fetch URL: ECONNRESET/);
  });

  it('rejects non-2xx responses', async () => {
    // Protects status check: error pages are not treated as content.
    fetchPublicUrl.mockResolvedValue(textResponse('nope', { status: 404 }));
    await expect(client.fetchText('https://example.com/')).rejects.toThrow(/HTTP 404/);
  });

  it('rejects non-text content types', async () => {
    // Protects content-type check: JSON/binary bodies are refused.
    fetchPublicUrl.mockResolvedValue(
      new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }),
    );
    await expect(client.fetchText('https://example.com/')).rejects.toThrow(/text content/);
  });

  it('rejects bodies larger than the byte cap', async () => {
    // Protects the size cap: >100 KB is refused rather than loaded into memory.
    fetchPublicUrl.mockResolvedValue(textResponse('a'.repeat(WEB_FETCH_MAX_BYTES + 1)));
    await expect(client.fetchText('https://example.com/')).rejects.toThrow(/too large/);
  });

  it('returns the text of a 2xx text response (exactly at the cap)', async () => {
    // Protects the happy path and the cap boundary: a body of exactly max bytes is accepted verbatim.
    const body = 'a'.repeat(WEB_FETCH_MAX_BYTES);
    fetchPublicUrl.mockResolvedValue(textResponse(body));
    await expect(client.fetchText('https://example.com/readme')).resolves.toBe(body);
    expect(fetchPublicUrl).toHaveBeenCalledWith('https://example.com/readme', expect.any(AbortSignal));
  });
});
