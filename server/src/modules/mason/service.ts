import {
  MasonBoard,
  MasonEpicBoard,
  MasonInbox,
  MasonInboxList,
  MasonPeek,
  MasonTicket,
  type MasonReadCommand,
} from '@devdigest/shared/contracts/mason.js';
import type { Container } from '../../platform/container.js';
import { AppError, ValidationError } from '../../platform/errors.js';
import { MasonCliError } from '../../platform/mason-errors.js';
import { redactText } from '../../platform/redact-text.js';
import { CACHE_TTL_MS, INBOX_FANOUT_CONCURRENCY, INBOX_FANOUT_DEADLINE_MS } from './constants.js';
import { TtlCache, isValidKey, mergeInbox, zodIssueExcerpt } from './helpers.js';

/** Fields that are identifiers, not free text: never redacted (AC-18). */
const UNREDACTED_FIELDS = new Set(['key', 'id', 'schema']);

/** Codes of a failed `explain` that leave the inbox usable (defaults for that ticket). */
const PARTIAL_EXPLAIN_CODES = new Set(['not_found', 'MASON_CLI_ERROR', 'MASON_BAD_OUTPUT']);

/** Deep copy of a DTO with `redactText` applied to every string except key / id / schema. */
function redactDto<T>(value: T): T {
  const walk = (v: unknown, name?: string): unknown => {
    if (typeof v === 'string') return name !== undefined && UNREDACTED_FIELDS.has(name) ? v : redactText(v, Infinity);
    if (Array.isArray(v)) return v.map((x) => walk(x));
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
    }
    return v;
  };
  return walk(value) as T;
}

/**
 * Mason cockpit reads (the writes are in actions.ts). Talks to the CLI only through the `MasonCli` port.
 * No DB, no writes. One instance per plugin so the 10 s cache is shared.
 */
export class MasonService {
  private readonly cache: TtlCache<unknown>;
  private readonly fanoutDeadlineMs: number;

  constructor(
    private readonly container: Container,
    opts: { now?: () => number; ttlMs?: number; fanoutDeadlineMs?: number } = {},
  ) {
    this.fanoutDeadlineMs = opts.fanoutDeadlineMs ?? INBOX_FANOUT_DEADLINE_MS;
    this.cache = new TtlCache<unknown>(opts.ttlMs ?? CACHE_TTL_MS, opts.now);
  }

  /** Part of every cache key, so a changed CLI path never serves stale data. */
  private get cliPath(): string {
    return this.container.config.masonCliPath || 'default';
  }

  private read(cacheKey: string, cmd: MasonReadCommand): Promise<unknown> {
    return this.cache.get(`${cacheKey}:${this.cliPath}`, () => this.container.masonCli.read(cmd));
  }

  async getBoard(): Promise<MasonBoard> {
    const raw = await this.read('board', { cmd: 'status' });
    const parsed = MasonBoard.safeParse(raw);
    if (!parsed.success) {
      throw new MasonCliError('MASON_BAD_OUTPUT', 'Mason status output has an unexpected shape', {
        excerpt: redactText(zodIssueExcerpt(parsed.error), 300),
      });
    }
    return redactDto(parsed.data);
  }

  /** One CLI call for the whole Epic: the cards are never explained one by one. */
  async getEpicBoard(key: string): Promise<MasonEpicBoard> {
    if (!isValidKey(key)) throw new ValidationError('Invalid Epic key');
    const raw = await this.read(`epic:${key}`, { cmd: 'board', key });
    const schema = (raw as { schema?: unknown } | null)?.schema;
    if (schema !== undefined && schema !== 'epic-board.v1') {
      throw new MasonCliError(
        'MASON_UNSUPPORTED_SCHEMA',
        `Unsupported board schema: ${redactText(String(schema), 100)}`,
      );
    }
    const parsed = MasonEpicBoard.safeParse(raw);
    if (!parsed.success) {
      throw new MasonCliError('MASON_BAD_OUTPUT', 'Mason board output has an unexpected shape', {
        excerpt: redactText(zodIssueExcerpt(parsed.error), 300),
      });
    }
    return redactDto(parsed.data);
  }

  /** The Jira ticket before it is started. Read past the cache: the owner decides on it. */
  async peek(key: string): Promise<MasonPeek> {
    if (!isValidKey(key)) throw new ValidationError('Invalid ticket key');
    const parsed = MasonPeek.safeParse(await this.container.masonCli.read({ cmd: 'peek', key }));
    if (!parsed.success) {
      throw new MasonCliError('MASON_BAD_OUTPUT', 'Mason peek output has an unexpected shape', {
        excerpt: redactText(zodIssueExcerpt(parsed.error), 300),
      });
    }
    return redactDto(parsed.data);
  }

  async getTicket(key: string): Promise<MasonTicket> {
    return redactDto(await this.fetchTicket(key));
  }

  /** Read past the cache, for a decision. Same redacted text as the pages show. */
  async getFreshTicket(key: string): Promise<MasonTicket> {
    this.cache.clear(`explain:${key}:`);
    return this.getTicket(key);
  }

  /** Drop everything read before a write. */
  forget(): void {
    this.cache.clear();
  }

  /** Not cached: a new test replaces the pictures. */
  testShot(key: string, child: string, file: string): Promise<Uint8Array> {
    return this.container.masonCli.readTestShot(key, child, file);
  }

  async getInbox(): Promise<MasonInbox> {
    const raw = await this.read('inbox', { cmd: 'inbox' });
    const parsed = MasonInboxList.safeParse(raw);
    if (!parsed.success) {
      throw new MasonCliError('MASON_BAD_OUTPUT', 'Mason inbox output has an unexpected shape', {
        excerpt: redactText(zodIssueExcerpt(parsed.error), 300),
      });
    }
    // Defense in depth: an item whose ticket is not a valid key is dropped, never read or shown.
    const items = parsed.data.items.filter((i) => isValidKey(i.ticket));
    const keys = [...new Set(items.map((i) => i.ticket))];
    const tickets = await this.explainAll(keys);
    return redactDto({ items: mergeInbox(items, tickets) });
  }

  /**
   * Explain every key with a small worker pool under one overall deadline. After the deadline
   * no new read starts and the tickets still missing simply get defaults in `mergeInbox`.
   */
  private async explainAll(keys: string[]): Promise<Map<string, MasonTicket>> {
    const tickets = new Map<string, MasonTicket>();
    const queue = [...keys];
    let expired = false;
    const worker = async () => {
      while (!expired) {
        const key = queue.shift();
        if (key === undefined) return;
        try {
          const t = await this.fetchTicket(key);
          if (!expired) tickets.set(key, t);
        } catch (err) {
          // A broken explain only costs that ticket its extras; infrastructure errors fail the inbox.
          if (err instanceof AppError && PARTIAL_EXPLAIN_CODES.has(err.code)) continue;
          throw err;
        }
      }
    };
    const work = Promise.all(
      Array.from({ length: Math.min(INBOX_FANOUT_CONCURRENCY, keys.length) }, worker),
    );
    work.catch(() => undefined); // a late failure after the deadline must not be unhandled
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        expired = true;
        resolve();
      }, this.fanoutDeadlineMs);
    });
    try {
      await Promise.race([work, deadline]);
    } finally {
      // Stop the other workers too: after a worker throws (or the deadline passes) nothing new may start.
      expired = true;
      clearTimeout(timer);
    }
    return new Map(tickets);
  }

  /** Parsed, schema-checked, NOT yet redacted. */
  private async fetchTicket(key: string): Promise<MasonTicket> {
    if (!isValidKey(key)) throw new ValidationError('Invalid ticket key');
    const raw = await this.read(`explain:${key}`, { cmd: 'explain', key });
    const schema = (raw as { schema?: unknown } | null)?.schema;
    if (schema !== undefined && schema !== 'explain.v1') {
      throw new MasonCliError(
        'MASON_UNSUPPORTED_SCHEMA',
        `Unsupported explain schema: ${redactText(String(schema), 100)}`,
      );
    }
    const parsed = MasonTicket.safeParse(raw);
    if (!parsed.success) {
      throw new MasonCliError('MASON_BAD_OUTPUT', 'Mason explain output has an unexpected shape', {
        excerpt: redactText(zodIssueExcerpt(parsed.error), 300),
      });
    }
    return parsed.data;
  }
}
