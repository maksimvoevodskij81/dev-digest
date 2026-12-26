import { z } from 'zod';

/**
 * Mason cockpit. Mirrors the flow-engine CLI JSON:
 * `status --json`, `inbox --json`, `explain <KEY> --json` (schema `explain.v1`).
 * Enums from Mason are plain strings and objects are NOT strict, so a new Mason value
 * or field does not break the page. Only the `schema` literal is pinned.
 */

/** Ticket key, e.g. `ABC-123`. No `m` flag, so a trailing newline is rejected. */
export const MASON_KEY_RE = /^[A-Z]+-\d+$/;
/** Inbox item id: letters, digits, `-`, 1..40 chars. */
export const MASON_ITEM_ID_RE = /^[A-Za-z0-9-]{1,40}$/;

export const MasonTokens = z.object({
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
});
export type MasonTokens = z.infer<typeof MasonTokens>;

/** One row of `status --json`. `tokens` / `costUsd` may be null (spec shape). */
export const MasonBoardItem = z.object({
  key: z.string(),
  kind: z.string(),
  stage: z.string(),
  park: z.string().nullable(),
  openItems: z.number(),
  tokens: MasonTokens.nullable(),
  costUsd: z.number().nullable(),
});
export type MasonBoardItem = z.infer<typeof MasonBoardItem>;

export const MasonSkipped = z.object({ key: z.string(), reason: z.string() });
export type MasonSkipped = z.infer<typeof MasonSkipped>;

/** `status --json` / GET /mason/board. */
export const MasonBoard = z.object({
  tickets: z.array(MasonBoardItem),
  skipped: z.array(MasonSkipped),
});
export type MasonBoard = z.infer<typeof MasonBoard>;

const MasonTrap = z.object({
  code: z.string(),
  command: z.string().optional(),
  say: z.string(),
  fix: z.string().optional(),
});

const MasonNextStep = z.object({ command: z.string(), paid: z.boolean(), why: z.string() });

const MasonChild = z.object({
  id: z.string(),
  repo: z.string(),
  title: z.string(),
  status: z.string(),
  pr: z.number().nullable(),
  dependsOn: z.array(z.string()),
});

const MasonOpenItem = z.object({
  id: z.string(),
  kind: z.string(),
  child: z.string().nullable(),
  title: z.string(),
  createdAt: z.string(),
  files: z.array(z.string()),
  choices: z.array(z.string()),
  depth: z.enum(['deep', 'short']),
});

/** `explain <KEY> --json` (explain.v1) / GET /mason/tickets/:key. */
export const MasonTicket = z.object({
  schema: z.literal('explain.v1'),
  key: z.string(),
  kind: z.string(),
  route: z.string().optional(),
  stage: z.string(),
  stages: z.array(z.string()),
  park: z.string().nullable(),
  children: z.array(MasonChild),
  open: z.array(MasonOpenItem),
  decidedNotHandled: z.array(z.string()),
  tokens: MasonTokens,
  traps: z.array(MasonTrap),
  next: MasonNextStep.nullable(),
});
export type MasonTicket = z.infer<typeof MasonTicket>;

/** `inbox --json` item (CLI shape, AC-43). */
export const MasonInboxListItem = z.object({
  id: z.string(),
  ticket: z.string(),
  kind: z.string(),
  title: z.string(),
  createdAt: z.string(),
});
export type MasonInboxListItem = z.infer<typeof MasonInboxListItem>;

export const MasonInboxList = z.object({ items: z.array(MasonInboxListItem) });
export type MasonInboxList = z.infer<typeof MasonInboxList>;

/** GET /mason/inbox item: the CLI item plus files, choices, depth from `explain`. */
export const MasonInboxItem = MasonInboxListItem.extend({
  files: z.array(z.string()),
  choices: z.array(z.string()),
  depth: z.enum(['deep', 'short']),
});
export type MasonInboxItem = z.infer<typeof MasonInboxItem>;

export const MasonInbox = z.object({ items: z.array(MasonInboxItem) });
export type MasonInbox = z.infer<typeof MasonInbox>;

/** POST /mason/tickets/:key/decide: approve or reject one open item, then `run` the ticket. */
export const MasonDecision = z.object({
  itemId: z.string().regex(MASON_ITEM_ID_RE),
  reject: z.boolean(),
  /** The title the owner saw: a decision on a text that changed since is refused. */
  title: z.string(),
  /** The owner accepted the trap RUN_CLOSES_TICKET. */
  confirmClose: z.boolean(),
});
export type MasonDecision = z.infer<typeof MasonDecision>;

/** The last `run <KEY>` started here for a ticket. Kept in memory only. */
export const MasonRunJob = z.object({
  jobId: z.string(),
  key: z.string(),
  state: z.enum(['running', 'finished', 'failed', 'cancelled']),
  exitCode: z.number().nullable(),
  /** End of the output, redacted. */
  tail: z.string(),
  startedAt: z.string(),
});
export type MasonRunJob = z.infer<typeof MasonRunJob>;

export const MasonDecisionResult = z.object({
  /** Null when the decision is saved but no run was started, see `notStarted`. */
  job: MasonRunJob.nullable(),
  notStarted: z.enum(['closes_ticket', 'state_unknown', 'run_error']).nullable(),
});
export type MasonDecisionResult = z.infer<typeof MasonDecisionResult>;

/** GET /mason/runs */
export const MasonRuns = z.object({ writesEnabled: z.boolean(), jobs: z.array(MasonRunJob) });
export type MasonRuns = z.infer<typeof MasonRuns>;

export const MasonErrorCode = z.enum([
  'MASON_NOT_INSTALLED',
  'MASON_HOME_MISSING',
  'MASON_TIMEOUT',
  'MASON_BAD_OUTPUT',
  'MASON_UNSUPPORTED_SCHEMA',
  'MASON_BUSY',
  'MASON_ITEM_CLOSED',
  'MASON_CLI_ERROR',
  'MASON_WRITES_DISABLED',
]);
export type MasonErrorCode = z.infer<typeof MasonErrorCode>;

/** Only these details may reach the browser (AC-40). */
export const MasonErrorDetails = z.object({
  cliPath: z.string().optional(),
  flowHome: z.string().optional(),
  exitCode: z.number().optional(),
  excerpt: z.string().optional(),
});
export type MasonErrorDetails = z.infer<typeof MasonErrorDetails>;

export type MasonReadCommand = { cmd: 'status' } | { cmd: 'inbox' } | { cmd: 'explain'; key: string };

/** A started `run <KEY>`. `done` never rejects. */
export interface MasonRunHandle {
  done: Promise<{ exitCode: number | null; tail: string }>;
  /** Kills the process group. */
  cancel(): void;
}

/**
 * Port to the Mason CLI. The CLI path is held by the adapter (from config), never a call option.
 */
export interface MasonCli {
  /** One read-only command; returns the parsed JSON (unvalidated). */
  read(cmd: MasonReadCommand): Promise<unknown>;
  /** `approve <id> [--reject]`. Resolves only when the CLI closed the item. */
  decide(itemId: string, reject: boolean): Promise<void>;
  /** `run <key>`. Can take long and cost money. */
  startRun(key: string): Promise<MasonRunHandle>;
}
