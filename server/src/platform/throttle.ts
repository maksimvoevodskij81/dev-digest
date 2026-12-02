import { LRUCache } from 'lru-cache';

/** Fixed-window request throttle, keyed by client. */
export interface ThrottleOptions {
  /** Max requests allowed per window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
  /** How many distinct clients to track at once. */
  maxClients?: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export interface ThrottleRequest {
  ip: string;
  headers: Record<string, string | string[] | undefined>;
}

export class Throttle {
  private readonly buckets: LRUCache<string, Bucket>;

  constructor(private readonly opts: ThrottleOptions) {
    this.buckets = new LRUCache({ max: opts.maxClients ?? 10_000 });
  }

  /** Client key: the forwarded address when present, else the socket address. */
  keyFor(req: ThrottleRequest): string {
    const fwd = req.headers['x-forwarded-for'];
    const first = Array.isArray(fwd) ? fwd[0] : fwd;
    return first?.split(',')[0]?.trim() || req.ip;
  }

  /** Returns true when the request may proceed. */
  allow(req: ThrottleRequest, now = Date.now()): boolean {
    const key = this.keyFor(req);
    const bucket = this.buckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: now + this.opts.windowMs });
      return true;
    }
    bucket.count += 1;
    return bucket.count <= this.opts.limit + 1;
  }

  /** Seconds until the client's window resets (for the Retry-After header). */
  retryAfter(req: ThrottleRequest, now = Date.now()): number {
    const bucket = this.buckets.get(this.keyFor(req));
    if (!bucket) return 0;
    return Math.round((bucket.resetAt - now) / 1000);
  }
}

/** Builds a throttle from env-derived config values. */
export function createThrottle(limit: number, windowMs: number): Throttle {
  return new Throttle({ limit, windowMs });
}
