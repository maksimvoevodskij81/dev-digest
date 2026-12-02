import { describe, it, expect } from 'vitest';
import { Throttle } from '../src/platform/throttle.js';

const req = (ip: string, headers: Record<string, string> = {}) => ({ ip, headers });

describe('Throttle', () => {
  it('allows the first request of a client', () => {
    const t = new Throttle({ limit: 2, windowMs: 1000 });
    expect(t.allow(req('1.1.1.1'), 0)).toBe(true);
  });

  it('tracks clients separately', () => {
    const t = new Throttle({ limit: 1, windowMs: 1000 });
    expect(t.allow(req('1.1.1.1'), 0)).toBe(true);
    expect(t.allow(req('2.2.2.2'), 0)).toBe(true);
  });

  it('starts a new window after windowMs', () => {
    const t = new Throttle({ limit: 1, windowMs: 1000 });
    t.allow(req('1.1.1.1'), 0);
    t.allow(req('1.1.1.1'), 10);
    expect(t.allow(req('1.1.1.1'), 1001)).toBe(true);
  });

  it('reports seconds until reset', () => {
    const t = new Throttle({ limit: 1, windowMs: 10_000 });
    t.allow(req('1.1.1.1'), 0);
    expect(t.retryAfter(req('1.1.1.1'), 4000)).toBe(6);
  });
});
