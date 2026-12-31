import { z } from 'zod';

/**
 * Mason cockpit. Mirrors the flow-engine CLI JSON:
 * `status --json`, `inbox --json`, `explain <KEY> --json` (schema `explain.v1`), `board <EPIC> --json` (schema `epic-board.v1`).
 * Enums from Mason are plain strings and objects are NOT strict, so a new Mason value
 * or field does not break the page. Only the `schema` literal is pinned.
 */

/** Ticket key, e.g. `ABC-123`. No `m` flag, so a trailing newline is rejected. */
export const MASON_KEY_RE = /^[A-Z]+-\d+$/;
/** Inbox item id: letters, digits, `-`, 1..40 chars. */
export const MASON_ITEM_ID_RE = /^[A-Za-z0-9-]{1,40}$/;
/** Child id of a ticket, e.g. `c1`. */
export const MASON_CHILD_ID_RE = /^c\d+$/;
/** File name of a test screenshot, e.g. `case-1.png`. */
export const MASON_SHOT_FILE_RE = /^case-[0-9]{1,3}\.png$/;

export const MasonTokens = z.object({
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
});
export type MasonTokens = z.infer<typeof MasonTokens>;

/** What Mason does. The texts are fixed words of the engine. New engines only. */
export const MasonActivity = z.object({
  /** Only while a run works on the ticket. */
  now: z.object({ say: z.string(), since: z.string() }).optional(),
  /** The last finished pieces of work, oldest first. */
  done: z.array(z.object({ say: z.string(), at: z.string() })),
  /** The ticket stands still, but no person is needed. */
  waiting: z.string().optional(),
  /** A fix round on the open PR; `asked`: the owner asked for it. */
  round: z.object({ n: z.number(), asked: z.boolean() }).optional(),
});
export type MasonActivity = z.infer<typeof MasonActivity>;

/** One row of `status --json`. `tokens` / `costUsd` may be null (spec shape). */
export const MasonBoardItem = z.object({
  key: z.string(),
  kind: z.string(),
  stage: z.string(),
  park: z.string().nullable(),
  openItems: z.number(),
  tokens: MasonTokens.nullable(),
  costUsd: z.number().nullable(),
  /** The Jira title; new engines only. */
  title: z.string().optional(),
  /** "Start over" is possible now; new engines only. */
  canRestart: z.boolean().optional(),
  /** Time Mason worked, waiting not counted. While `workingSince` is set, add the time since then. New engines only. */
  workMs: z.number().optional(),
  /** Start of the stage that runs now; absent when nothing runs. */
  workingSince: z.string().optional(),
  activity: MasonActivity.optional(),
  /** The PR waits only for a review by these people or teams: nothing for the owner to do. New engines only. */
  reviewBy: z.array(z.string()).optional(),
});
export type MasonBoardItem = z.infer<typeof MasonBoardItem>;

export const MasonSkipped = z.object({ key: z.string(), reason: z.string() });
export type MasonSkipped = z.infer<typeof MasonSkipped>;

/** A ticket the owner archived (`close`). */
export const MasonClosedTicket = z.object({
  key: z.string(),
  title: z.string().optional(),
  stage: z.string(),
  note: z.string(),
  at: z.string(),
  canRestart: z.boolean(),
});
export type MasonClosedTicket = z.infer<typeof MasonClosedTicket>;

/** `status --json` / GET /mason/board. */
export const MasonBoard = z.object({
  tickets: z.array(MasonBoardItem),
  skipped: z.array(MasonSkipped),
  /** Absent from an engine that cannot add, archive or restart from here. Its keys are in `skipped` too. */
  closed: z.array(MasonClosedTicket).optional(),
  /** Every stage in order; new engines only. */
  stages: z.array(z.string()).optional(),
});
export type MasonBoard = z.infer<typeof MasonBoard>;

const MasonTrap = z.object({
  code: z.string(),
  command: z.string().optional(),
  say: z.string(),
  fix: z.string().optional(),
});

const MasonNextStep = z.object({ command: z.string(), paid: z.boolean(), why: z.string() });

/** One request of a test case. Bodies and answers come redacted and cut by the engine. */
const MasonTestStep = z.object({
  request: z.string(),
  body: z.string().optional(),
  expected: z.string(),
  status: z.number().optional(),
  ms: z.number().optional(),
  answer: z.string().optional(),
  ok: z.boolean(),
});

/** `test` of a child: API checks on the test environment after the merge. New engines only. `verdict` is a plain string: a new value must not break the page. */
export const MasonTest = z.object({
  /** The repo is set up and the PR is merged. The engine learns about the deploy only when the test starts. */
  available: z.boolean(),
  why: z.string().optional(),
  last: z
    .object({
      at: z.string(),
      sha: z.string(),
      /** pass | fail | partial */
      verdict: z.string(),
      note: z.string().optional(),
      question: z.string().optional(),
      costUsd: z.number(),
      cases: z.array(
        z.object({
          title: z.string(),
          ac: z.string().optional(),
          control: z.boolean(),
          /** pass | fail | not_run */
          verdict: z.string(),
          why: z.string().optional(),
          /** File name of the browser screenshot. Plain string: a strange value must not break the page. */
          screenshot: z.string().optional(),
          steps: z.array(MasonTestStep),
        }),
      ),
      cannotTest: z.array(z.object({ ac: z.string().optional(), why: z.string() })),
      /** Requests of a web run that could change data. `allowed: false`: the lock stopped it, `why` says the reason. */
      writes: z.array(z.object({ request: z.string(), body: z.string().optional(), allowed: z.boolean(), why: z.string().optional() })).optional(),
    })
    .optional(),
});
export type MasonTest = z.infer<typeof MasonTest>;

const MasonChild = z.object({
  id: z.string(),
  repo: z.string(),
  title: z.string(),
  status: z.string(),
  pr: z.number().nullable(),
  dependsOn: z.array(z.string()),
  test: MasonTest.optional(),
});

/** `explain` of a green PR (`pr_decision` item), new engines only. `recommend` is a plain string: a new value must not break the page. */
export const MasonPrDecision = z.object({
  child: z.string(),
  sha: z.string(),
  number: z.number(),
  url: z.string(),
  recommend: z.string(),
  why: z.string(),
  /** A ready question or phrase for the text field. */
  ask: z.string(),
  open: z.array(z.string()),
  fixed: z.array(z.string()),
  /** Optional improvements with a ready phrase for "finish"; they never block a merge. New engines only. */
  suggest: z.array(z.object({ problem: z.string(), now: z.string(), after: z.string(), ref: z.string(), request: z.string() })).optional(),
  recheck: z.array(z.object({ question: z.string(), answer: z.string(), refs: z.array(z.string()) })),
  /** Where the approval of a colleague stands; a merge needs it. `state`: needed | waiting (the owner sent it to review) | changes | approved. New engines only. */
  approval: z.object({ state: z.string(), by: z.array(z.string()), said: z.string().optional() }).optional(),
  /** What colleagues wrote on the PR, with Mason's view of each. `verdict`: real | false_positive | unclear. New engines only. */
  comments: z.array(z.object({ by: z.string(), say: z.string(), verdict: z.string(), why: z.string(), request: z.string(), url: z.string() })).optional(),
});
export type MasonPrDecision = z.infer<typeof MasonPrDecision>;

const MasonOpenItem = z.object({
  id: z.string(),
  kind: z.string(),
  child: z.string().nullable(),
  title: z.string(),
  createdAt: z.string(),
  files: z.array(z.string()),
  choices: z.array(z.string()),
  depth: z.enum(['deep', 'short']),
  /** Only for kind `gate_red`, and only from a new engine: why the gate stopped. A plain string: a new value must not break the page. */
  cause: z.string().optional(),
  /** Only for kind `pr_decision`, and only from a new engine. */
  decision: MasonPrDecision.optional(),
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
  /** The items the engine closed as OK itself; absent when there are none, and from an old engine. */
  engineDecided: z.array(z.object({ id: z.string() })).optional(),
  tokens: MasonTokens,
  traps: z.array(MasonTrap),
  next: MasonNextStep.nullable(),
  activity: MasonActivity.optional(),
});
export type MasonTicket = z.infer<typeof MasonTicket>;

const MasonEpicItem = z.object({
  id: z.string(),
  kind: z.string(),
  title: z.string(),
  child: z.string().nullable(),
  createdAt: z.string(),
});

/** The Epic was parked or closed by hand: when, and the note. */
const MasonEpicMark = z.object({ at: z.string(), text: z.string() }).nullable();

const MasonEpicPr = z.object({
  number: z.number(),
  /** Null when the files hold no link. */
  url: z.string().nullable(),
  /** open | merged | closed, or null when the files do not say. */
  state: z.string().nullable(),
  asOf: z.string().nullable(),
  /** green | red | pending | no_ci, or null. */
  ci: z.string().nullable(),
  ciAsOf: z.string().nullable(),
});

const MasonEpicWait = z.object({
  kind: z.string(),
  key: z.string().optional(),
  type: z.string().optional(),
  state: z.string().optional(),
  id: z.string().optional(),
  text: z.string().optional(),
  via: z.string().optional(),
});

const MasonEpicComment = z.object({
  author: z.string().nullable(),
  automatic: z.boolean(),
  at: z.string().nullable(),
  text: z.string(),
  cut: z.boolean(),
});

const MasonEpicCard = z.object({
  key: z.string(),
  title: z.string(),
  type: z.string().nullable(),
  inPlan: z.boolean(),
  repos: z.array(z.string()),
  jiraStatus: z.object({ value: z.string(), asOf: z.string().nullable() }).nullable(),
  /** questions | waiting | ready | working | needs_you | pr_open | done today; a new value must not break the page. */
  column: z.string(),
  why: z.string(),
  text: z.string().nullable(),
  stage: z.string().nullable(),
  running: z.boolean(),
  merged: z.boolean(),
  flags: z.array(z.string()),
  waitsFor: z.array(MasonEpicWait),
  items: z.array(MasonEpicItem),
  quietItems: z.number(),
  children: z.array(
    z.object({ id: z.string(), repo: z.string(), status: z.string(), pr: MasonEpicPr.nullable() }),
  ),
  /** Null when the trace cannot be read: unknown, never 0. */
  costUsd: z.number().nullable(),
  comments: z
    .object({ asOf: z.string().nullable(), total: z.number(), latest: z.array(MasonEpicComment) })
    .nullable(),
  problems: z.array(z.string()),
});

/** `board <EPIC> --json` (epic-board.v1) / GET /mason/epics/:key. */
export const MasonEpicBoard = z.object({
  schema: z.literal('epic-board.v1'),
  at: z.string(),
  /** Base of the Jira links; null when Mason has none. */
  jiraBase: z.string().nullable(),
  epic: z.object({
    key: z.string(),
    title: z.string(),
    stage: z.string().nullable(),
    running: z.boolean(),
    parked: MasonEpicMark,
    closed: MasonEpicMark,
    items: z.array(MasonEpicItem),
    costUsd: z.number().nullable(),
  }),
  /** status: none | waiting | approved | edited | unreadable. */
  plan: z.object({
    status: z.string(),
    version: z.number().nullable(),
    createdAt: z.string().nullable(),
    approvedAt: z.string().nullable(),
    error: z.string().nullable(),
  }),
  childrenAsOf: z.string().nullable(),
  totals: z.object({
    tickets: z.number(),
    merged: z.number(),
    costUsd: z.number(),
    costUnknown: z.array(z.string()),
  }),
  problems: z.array(z.string()),
  cards: z.array(MasonEpicCard),
});
export type MasonEpicBoard = z.infer<typeof MasonEpicBoard>;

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

/** GET /mason/inbox item: the CLI item plus files, choices, depth and cause from `explain`. */
export const MasonInboxItem = MasonInboxListItem.extend({
  files: z.array(z.string()),
  choices: z.array(z.string()),
  depth: z.enum(['deep', 'short']),
  cause: z.string().optional(),
});
export type MasonInboxItem = z.infer<typeof MasonInboxItem>;

export const MasonInbox = z.object({ items: z.array(MasonInboxItem) });
export type MasonInbox = z.infer<typeof MasonInbox>;

/** POST /mason/tickets/:key/decide: approve or reject one open item, then `run` the ticket. */
export const MasonDecision = z.object({
  itemId: z.string().regex(MASON_ITEM_ID_RE),
  reject: z.boolean(),
  /** With `reject: false`: the choice `approve-no-devdigest`, only for an item that lists it. */
  noDevdigest: z.boolean().optional(),
  /** The title the owner saw: a decision on a text that changed since is refused. */
  title: z.string(),
  /** The owner accepted the trap RUN_CLOSES_TICKET. */
  confirmClose: z.boolean(),
});
export type MasonDecision = z.infer<typeof MasonDecision>;

/** Max length of the owner's phrase or question for `finish` / `recheck` (the engine cuts at the same size). */
export const MASON_PR_TEXT_MAX = 500;
const PrTarget = { child: z.string().regex(MASON_CHILD_ID_RE), sha: z.string().regex(/^[0-9a-f]{40}$/) };
/** Free text: not empty, no line breaks, and never starts with `-` (the CLI could read it as a flag). */
const PrText = z.string().trim().min(1).max(MASON_PR_TEXT_MAX).regex(/^[^-\p{Cc}][^\p{Cc}]*$/u);

/** POST /mason/tickets/:key/pr-decision: the owner's choice on a green PR. */
export const MasonPrDecisionBody = z.discriminatedUnion('action', [
  z.object({ action: z.literal('merge'), ...PrTarget, acceptRisk: z.boolean() }),
  z.object({ action: z.literal('send-review'), ...PrTarget }),
  z.object({ action: z.literal('finish'), ...PrTarget, text: PrText }),
  z.object({ action: z.literal('recheck'), ...PrTarget, text: PrText }),
]);
export type MasonPrDecisionBody = z.infer<typeof MasonPrDecisionBody>;

/** POST /mason/tickets/:key/test: `test <KEY> <cN>`. The note follows the same rules as the PR texts. */
export const MasonTestBody = z.object({ child: PrTarget.child, note: PrText.optional() });
export type MasonTestBody = z.infer<typeof MasonTestBody>;

/** GET /mason/tickets/:key/peek: the Jira ticket, before it is started. `board` = where it already is (active, closed, done, old-flow). */
export const MasonPeek = z.object({ key: z.string(), title: z.string(), type: z.string(), status: z.string(), board: z.string().nullable() });
export type MasonPeek = z.infer<typeof MasonPeek>;

/** POST /mason/tickets/:key/action. `start`, `continue` (= restore) and `restart` then run the ticket. */
export const MasonTicketAction = z.object({ action: z.enum(['start', 'archive', 'restore', 'continue', 'restart']) });
export type MasonTicketAction = z.infer<typeof MasonTicketAction>;

/** The last `run <KEY>` or `test <KEY>` started here for a ticket. Kept in memory only. */
export const MasonRunJob = z.object({
  jobId: z.string(),
  key: z.string(),
  state: z.enum(['running', 'finished', 'failed', 'cancelled']),
  exitCode: z.number().nullable(),
  /** End of the output, redacted. */
  tail: z.string(),
  startedAt: z.string(),
  /** Absent for a run. */
  kind: z.literal('test').optional(),
  /** The child a test checks. */
  child: z.string().optional(),
});
export type MasonRunJob = z.infer<typeof MasonRunJob>;

export const MasonDecisionResult = z.object({
  /** Null when the decision is saved but no run was started, see `notStarted`. */
  job: MasonRunJob.nullable(),
  notStarted: z.enum(['closes_ticket', 'state_unknown', 'run_error', 'merge_pending']).nullable(),
});
export type MasonDecisionResult = z.infer<typeof MasonDecisionResult>;

/** GET /mason/runs */
export const MasonRuns = z.object({ writesEnabled: z.boolean(), jobs: z.array(MasonRunJob) });
export type MasonRuns = z.infer<typeof MasonRuns>;

/** The engine's limit of one text. */
export const MASON_TRANSLATE_MAX = 8000;
export const MasonTranslateBody = z.object({ text: z.string().trim().min(1).max(MASON_TRANSLATE_MAX) });
export const MasonTranslation = z.object({ text: z.string() });
export type MasonTranslation = z.infer<typeof MasonTranslation>;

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
  /** The engine refused; its words are in the message, its code (when it gives one) in `details.refusal`. */
  'MASON_REFUSED',
]);
export type MasonErrorCode = z.infer<typeof MasonErrorCode>;

/** Only these details may reach the browser (AC-40). */
export const MasonErrorDetails = z.object({
  cliPath: z.string().optional(),
  flowHome: z.string().optional(),
  exitCode: z.number().optional(),
  excerpt: z.string().optional(),
  /** The engine's own refusal code, e.g. OPEN_RISK or WRONG_DECISION_SHA. */
  refusal: z.string().optional(),
});
export type MasonErrorDetails = z.infer<typeof MasonErrorDetails>;

export type MasonReadCommand =
  | { cmd: 'status' }
  | { cmd: 'inbox' }
  | { cmd: 'explain'; key: string }
  | { cmd: 'board'; key: string }
  | { cmd: 'peek'; key: string };

/** One of `merge` / `finish` / `recheck`. The text is already checked by the adapter, too. */
export type MasonPrDecisionCommand = { key: string } & MasonPrDecisionBody;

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
  /** `approve <id> [--reject | --no-devdigest]`. Resolves only when the CLI closed the item. */
  decide(itemId: string, reject: boolean, noDevdigest?: boolean): Promise<void>;
  /** `merge` / `finish` / `recheck` of a green PR. Resolves with the engine's `{ok:true, ...}`; a refusal is MASON_REFUSED. */
  prDecision(cmd: MasonPrDecisionCommand): Promise<Record<string, unknown>>;
  /** `close` / `reopen` / `resume` / `restart`. A refusal is MASON_REFUSED with the engine's words. */
  ticketCommand(cmd: 'close' | 'reopen' | 'resume' | 'restart', key: string): Promise<void>;
  /** `run <key>`. Can take long and cost money. */
  startRun(key: string): Promise<MasonRunHandle>;
  /** `test <key> <cN> --json`: background like a run. `tail` is empty on success and Mason's sentence on a refusal. */
  startTest(key: string, body: MasonTestBody): Promise<MasonRunHandle>;
  /** `translate --json`: a text explained in Russian. A new text costs one small model call. */
  translate(text: string): Promise<string>;
  /** The PNG of one test screenshot, read from the engine's folder (no CLI call). Missing or refused: NotFoundError. */
  readTestShot(key: string, child: string, file: string): Promise<Uint8Array>;
}
