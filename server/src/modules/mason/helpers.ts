import type { ZodError } from 'zod';
import {
  MASON_ITEM_ID_RE,
  MASON_KEY_RE,
  type MasonInboxItem,
  type MasonInboxListItem,
  type MasonTicket,
} from '@devdigest/shared/contracts/mason.js';
import { CACHE_TTL_MS, ISSUE_EXCERPT_MAX } from './constants.js';

export function isValidKey(value: string): boolean {
  return MASON_KEY_RE.test(value);
}

export function isValidItemId(value: string): boolean {
  return MASON_ITEM_ID_RE.test(value);
}

interface CacheEntry<T> {
  value: T;
  at: number;
}

/**
 * Tiny in-memory cache: fresh value within the TTL, one shared in-flight promise per key,
 * a rejected load is never stored. Nothing is persisted (AC-7).
 */
export class TtlCache<T = unknown> {
  private readonly entries = new Map<string, CacheEntry<T>>();
  private readonly inflight = new Map<string, Promise<T>>();

  constructor(
    private readonly ttlMs: number = CACHE_TTL_MS,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async get(key: string, loader: () => Promise<T>): Promise<T> {
    const hit = this.entries.get(key);
    if (hit && this.now() - hit.at <= this.ttlMs) return hit.value;

    const pending = this.inflight.get(key);
    if (pending) return pending;

    const promise: Promise<T> = loader().then(
      (value) => {
        // A load that `clear` dropped may hold data from before a write: do not store it.
        if (this.inflight.get(key) !== promise) return value;
        this.entries.set(key, { value, at: this.now() });
        this.inflight.delete(key);
        return value;
      },
      (err: unknown) => {
        if (this.inflight.get(key) === promise) this.inflight.delete(key);
        throw err;
      },
    );
    this.inflight.set(key, promise);
    return promise;
  }

  /** Drop all entries and running loads, or only those whose key starts with `prefix`. */
  clear(prefix?: string): void {
    if (prefix === undefined) {
      this.entries.clear();
      this.inflight.clear();
      return;
    }
    for (const k of [...this.entries.keys()]) {
      if (k.startsWith(prefix)) this.entries.delete(k);
    }
    for (const k of [...this.inflight.keys()]) {
      if (k.startsWith(prefix)) this.inflight.delete(k);
    }
  }
}

/** Newest first by `createdAt`, ties by `id`. Fills files/choices/depth from `explain`. */
export function mergeInbox(
  list: MasonInboxListItem[],
  tickets: Map<string, MasonTicket>,
): MasonInboxItem[] {
  const openOf = (item: MasonInboxListItem) => tickets.get(item.ticket)?.open.find((o) => o.id === item.id);
  // a PR the owner sent to review waits for his colleagues, not for him, until one of them writes something that may need work
  const needsOwner = (item: MasonInboxListItem) => {
    const d = openOf(item)?.decision;
    return d?.approval?.state !== 'waiting' || !!d.comments?.some((c) => c.verdict !== 'false_positive');
  };
  const merged = list.filter(needsOwner).map((item): MasonInboxItem => {
    const open = openOf(item);
    return {
      ...item,
      files: open?.files ?? [],
      choices: open?.choices ?? [],
      depth: open?.depth ?? 'short',
      ...(open?.cause !== undefined && { cause: open.cause }),
    };
  });
  return merged.sort((a, b) => {
    const ta = Date.parse(a.createdAt);
    const tb = Date.parse(b.createdAt);
    if (ta !== tb && !Number.isNaN(ta) && !Number.isNaN(tb)) return tb - ta;
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** Paths and messages of a zod error only. Never the input values. */
export function zodIssueExcerpt(error: ZodError): string {
  const text = error.issues
    .map((i) => `${i.path.length ? i.path.join('.') : '(root)'}: ${i.message}`)
    .join('; ');
  return text.length > ISSUE_EXCERPT_MAX ? `${text.slice(0, ISSUE_EXCERPT_MAX - 3)}...` : text;
}
