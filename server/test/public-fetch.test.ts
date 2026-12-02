import { describe, it, expect, vi, beforeEach } from 'vitest';

// Any attempt to open a socket fails the test: refusals must happen before connect.
const httpsRequest = vi.hoisted(() => vi.fn());
vi.mock('node:https', () => ({ request: httpsRequest }));

import { BlockedHostError, fetchPublicUrl, isBlockedAddress } from '../src/adapters/http/public-fetch.js';

beforeEach(() => {
  httpsRequest.mockReset();
});

describe('isBlockedAddress', () => {
  const blocked = [
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '198.18.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '[::1]',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'ff02::1',
    '64:ff9b::7f00:1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:169.254.169.254',
    'example.com', // not an IP literal -> refused
    'localhost',
    '',
  ];
  it.each(blocked)('blocks %j', (ip) => {
    // Protects the SSRF denylist: private/loopback/link-local/mapped/non-IP inputs are refused.
    expect(isBlockedAddress(ip)).toBe(true);
  });

  const allowed = ['8.8.8.8', '1.1.1.1', '172.15.255.255', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'];
  it.each(allowed)('allows public %s', (ip) => {
    // Protects against over-blocking: public IPv4/IPv6 (incl. mapped public IPv4) stay fetchable.
    expect(isBlockedAddress(ip)).toBe(false);
  });
});

describe('fetchPublicUrl refusals (offline, before any connection)', () => {
  const refused = [
    'http://example.com/',
    'https://user:pass@example.com/',
    'https://user@example.com/',
    'https://localhost/',
    'https://foo.localhost/',
    'https://127.0.0.1/',
    'https://[::1]/',
    'https://[::ffff:127.0.0.1]/',
    'https://169.254.169.254/latest/meta-data',
    'https://10.0.0.5/',
  ];
  it.each(refused)('rejects %s without connecting', async (url) => {
    // Protects the SSRF guard: the URL is refused with BlockedHostError and no socket is opened.
    await expect(fetchPublicUrl(url, new AbortController().signal)).rejects.toBeInstanceOf(BlockedHostError);
    // Protects "before any connection": https.request was never reached.
    expect(httpsRequest).not.toHaveBeenCalled();
  });
});
