import type { z } from 'zod';
import type {
  LLMProvider,
  ModelInfo,
  CompletionRequest,
  CompletionResult,
  StructuredRequest,
  StructuredResult,
  ChatMessage,
  Embedder,
  GitHubClient,
  RepoRef,
  PrMeta,
  PrDetail,
  GitHubReviewPayload,
  CreateReviewCommentInput,
  PrReviewComment,
  RawDiscussion,
  OpenPrPayload,
  CommitFilesPayload,
  IssueMeta,
  GitClient,
  CloneOptions,
  UnifiedDiff,
  BlameLine,
  GitCommit,
  CodeIndex,
  CodeMatch,
  CodeSymbol,
  CodeReference,
  AuthProvider,
  AuthUser,
  AuthWorkspace,
  SecretsProvider,
  SecretKey,
} from '@devdigest/shared';
import type { MasonCli, MasonPrDecisionCommand, MasonReadCommand, MasonRunHandle, MasonTestBody } from '@devdigest/shared/contracts/mason.js';
import type { WebFetchClient } from '@devdigest/shared/contracts/web-fetch.js';
import type {
  GitHubActionsClient,
  RepoRef as ActionsRepoRef,
  ActionsRun,
  ActionsArtifact,
} from '@devdigest/shared/contracts/ci-export.js';
import { parseUnifiedDiff } from './git/diff-parser.js';
import { parseWithRepair } from '../platform/structured.js';
import { ArtifactTooLargeError, ExternalServiceError, NotFoundError } from '../platform/errors.js';

/**
 * Deterministic MOCK adapters for tests/dev — NO real network. Each mirrors the
 * adapter interface. The mock LLM returns a caller-supplied fixture (or a default)
 * for completeStructured, so review/grounding flows can be tested end-to-end.
 */

// ---------- Mock LLM ----------
export interface MockLLMOptions {
  models?: ModelInfo[];
  /** Fixture returned by completeStructured (validated against the schema). */
  structured?: unknown;
  /**
   * Per-schemaName fixtures for multi-call flows (e.g. the conventions 2-step
   * dialogue: 'ConventionFileSelection' then 'ConventionExtraction'). Looked up
   * by req.schemaName; falls back to `structured` when no entry matches.
   */
  structuredBySchema?: Record<string, unknown>;
  /**
   * Scripted attempts for completeStructured: each item is one request. An item that fails the
   * schema -> onAttempt 'invalid' + repair messages; the first valid one returns with
   * attempts = index + 1. Runs out (or exceeds maxRetries + 1) -> throws '... failed schema validation'.
   */
  structuredSequence?: unknown[];
  completionText?: string;
  embedding?: number[];
}

export class MockLLMProvider implements LLMProvider {
  readonly id: 'openai' | 'anthropic';
  public calls: { method: string; req: unknown }[] = [];
  /** Messages of each scripted request (structuredSequence mode only), snapshot at send time. */
  public requests: ChatMessage[][] = [];

  constructor(
    id: 'openai' | 'anthropic' = 'openai',
    private opts: MockLLMOptions = {},
  ) {
    this.id = id;
  }

  async listModels(): Promise<ModelInfo[]> {
    this.calls.push({ method: 'listModels', req: null });
    return (
      this.opts.models ?? [
        { id: 'gpt-4.1', provider: this.id === 'anthropic' ? 'anthropic' : 'openai' },
      ]
    );
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    this.calls.push({ method: 'complete', req });
    return {
      text: this.opts.completionText ?? 'mock completion',
      model: req.model,
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
    };
  }

  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push({ method: 'completeStructured', req });
    if (this.opts.structuredSequence) return this.runSequence(req, this.opts.structuredSequence);
    const fixture = this.opts.structuredBySchema?.[req.schemaName] ?? this.opts.structured ?? {};
    const parsed = (req.schema as z.ZodType<T>).safeParse(fixture);
    if (!parsed.success) {
      throw new Error(`MockLLMProvider fixture failed schema: ${parsed.error.message}`);
    }
    return {
      data: parsed.data,
      model: req.model,
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
      raw: JSON.stringify(fixture),
      attempts: 1,
    };
  }

  private async runSequence<T>(
    req: StructuredRequest<T>,
    sequence: unknown[],
  ): Promise<StructuredResult<T>> {
    const policy = req.policy;
    const messages: ChatMessage[] = [...req.messages];
    const max = (req.maxRetries ?? 2) + 1;
    for (let attempt = 1; attempt <= Math.min(max, sequence.length); attempt++) {
      policy?.beforeRequest?.(messages, attempt);
      this.requests.push([...messages]);
      const item = sequence[attempt - 1];
      const raw = typeof item === 'string' ? item : JSON.stringify(item);
      const parsed = parseWithRepair(req.schema, raw);
      if (parsed.ok) {
        policy?.onAttempt?.({ attempt, outcome: 'valid', tokensIn: 100, tokensOut: 50 });
        return {
          data: parsed.data,
          model: req.model,
          tokensIn: 100 * attempt,
          tokensOut: 50 * attempt,
          costUsd: 0.001 * attempt,
          raw,
          attempts: attempt,
        };
      }
      policy?.onAttempt?.({ attempt, outcome: 'invalid', tokensIn: 100, tokensOut: 50 });
      messages.push({ role: 'assistant', content: raw });
      messages.push({ role: 'user', content: parsed.repromptMessage });
    }
    throw new ExternalServiceError('Mock structured output failed schema validation');
  }

  async embed(texts: string[]): Promise<number[][]> {
    this.calls.push({ method: 'embed', req: texts });
    return texts.map(() => this.opts.embedding ?? new Array(1536).fill(0));
  }
}

// ---------- Mock Embedder ----------
export class MockEmbedder implements Embedder {
  readonly dims = 1536;
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((_, i) => new Array(1536).fill(0).map((_, j) => (i + j) % 2));
  }
}

// ---------- Mock GitHub ----------
export interface MockGitHubOptions {
  pulls?: PrMeta[];
  detail?: Partial<PrDetail>;
  login?: string;
  /** Existing inline review comments returned by listReviewComments. */
  comments?: PrReviewComment[];
  /** listAllReviewComments throws this. */
  listCommentsError?: Error;
  /** listAllReviewComments reports truncated: true. */
  truncated?: boolean;
  /** getFileAt results by path. */
  filesAt?: Record<string, string>;
  /** getDiscussion result; an Error is thrown. */
  discussion?: RawDiscussion | Error;
  /** Result of getRepoFork (default: not a fork). */
  repoFork?: { fork: boolean; parentOwner: string | null; sourceOwner?: string | null };
}

export class MockGitHubClient implements GitHubClient {
  public posted: { n: number; review: GitHubReviewPayload }[] = [];
  public openedPrs: OpenPrPayload[] = [];
  public committed: CommitFilesPayload[] = [];
  public createdComments: CreateReviewCommentInput[] = [];
  public listCommentsCalls = 0;
  public listCommentsOpts: { limit?: number; isRetryable?: (err: unknown) => boolean }[] = [];

  constructor(private opts: MockGitHubOptions = {}) {}

  async listPullRequests(_repo: RepoRef): Promise<PrMeta[]> {
    return (
      this.opts.pulls ?? [
        {
          number: 482,
          title: 'Add rate limiting to public API endpoints',
          author: 'marisa.koch',
          branch: 'feat/rate-limit-public',
          base: 'main',
          head_sha: 'a1b2c3d4',
          additions: 247,
          deletions: 38,
          files_count: 9,
          status: 'open',
          opened_at: '2026-06-01T00:00:00Z',
          updated_at: '2026-06-01T03:00:00Z',
        },
      ]
    );
  }

  async getPullRequest(_repo: RepoRef, n: number): Promise<PrDetail> {
    const base: PrDetail = {
      number: n,
      title: 'Add rate limiting to public API endpoints',
      author: 'marisa.koch',
      branch: 'feat/rate-limit-public',
      base: 'main',
      head_sha: 'a1b2c3d4',
      additions: 247,
      deletions: 38,
      files_count: 9,
      status: 'open',
      body: 'Add rate limiting. Closes #471.',
      files: [
        {
          path: 'src/config.ts',
          additions: 4,
          deletions: 0,
          patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
        },
      ],
      commits: [
        { sha: 'a1b2c3d4', message: 'Add limiter', author: 'marisa.koch', committed_at: null },
      ],
      linked_issue: null,
    };
    return { ...base, ...this.opts.detail };
  }

  async postReview(_repo: RepoRef, n: number, review: GitHubReviewPayload): Promise<{ id: string }> {
    this.posted.push({ n, review });
    return { id: `mock-review-${n}` };
  }

  async listReviewComments(_repo: RepoRef, _n: number): Promise<PrReviewComment[]> {
    return this.opts.comments ?? [];
  }

  async listAllReviewComments(
    _repo: RepoRef,
    _n: number,
    opts: { limit?: number; isRetryable?: (err: unknown) => boolean } = {},
  ): Promise<{ comments: PrReviewComment[]; truncated: boolean }> {
    this.listCommentsCalls++;
    this.listCommentsOpts.push(opts);
    if (this.opts.listCommentsError) throw this.opts.listCommentsError;
    const all = this.opts.comments ?? [];
    const limit = opts.limit ?? 500;
    return {
      comments: all.slice(0, limit),
      truncated: (this.opts.truncated ?? false) || all.length > limit,
    };
  }

  async getDiscussion(): Promise<RawDiscussion> {
    const d = this.opts.discussion;
    if (d instanceof Error) throw d;
    return d ?? { state: 'open', head_sha: 'a1b2c3d4', author: 'mock-user', threads: [], reviews: [], notes: [], missing: 0 };
  }

  async getFileAt(_repo: RepoRef, _sha: string, path: string): Promise<string | null> {
    return this.opts.filesAt?.[path] ?? null;
  }

  async createReviewComment(
    _repo: RepoRef,
    _n: number,
    input: CreateReviewCommentInput,
  ): Promise<PrReviewComment> {
    this.createdComments.push(input);
    return {
      id: this.createdComments.length,
      path: input.path,
      line: input.line,
      original_line: input.line,
      side: input.side ?? 'RIGHT',
      body: input.body,
      user: this.opts.login ?? 'mock-user',
      created_at: '2026-06-01T00:00:00Z',
      html_url: `https://github.com/mock/mock/pull/1#discussion_r${this.createdComments.length}`,
      in_reply_to_id: input.inReplyTo ?? null,
      is_outdated: false,
    };
  }

  async openPullRequest(_repo: RepoRef, payload: OpenPrPayload): Promise<{ url: string }> {
    this.openedPrs.push(payload);
    return { url: 'https://github.com/mock/mock/pull/1' };
  }

  async commitFiles(_repo: RepoRef, payload: CommitFilesPayload): Promise<{ branch: string }> {
    this.committed.push(payload);
    return { branch: payload.branch };
  }

  async findOpenPr(_repo: RepoRef, branch: string): Promise<{ url: string } | null> {
    const pr = this.openedPrs.find((p) => p.head === branch);
    return pr ? { url: 'https://github.com/mock/mock/pull/1' } : null;
  }

  async getIssue(_repo: RepoRef, n: number): Promise<IssueMeta> {
    return { number: n, title: `Issue #${n}`, body: 'mock issue', state: 'open' };
  }

  async getRepoFork(
    _repo: RepoRef,
  ): Promise<{ fork: boolean; parentOwner: string | null; sourceOwner: string | null }> {
    const r = this.opts.repoFork;
    return r
      ? { fork: r.fork, parentOwner: r.parentOwner, sourceOwner: r.sourceOwner ?? null }
      : { fork: false, parentOwner: null, sourceOwner: null };
  }

  async currentLogin(): Promise<string> {
    return this.opts.login ?? 'mock-user';
  }
}

// ---------- Mock Git ----------
export interface MockGitOptions {
  diff?: string;
  files?: Record<string, string>;
  /** Name-only diff result (drives the incremental indexer's "changed files since X" path). */
  diffNameOnly?: string[];
  /** Override `currentHead()` so tests can simulate "sha unchanged since last index". */
  head?: string;
  /** Head `currentHead()` returns AFTER `sync()` runs — simulates fetch+reset advancing HEAD. */
  syncedHead?: string;
}

export class MockGitClient implements GitClient {
  public cloned: { repo: RepoRef; url: string }[] = [];
  public syncs: { repo: RepoRef; branch: string }[] = [];
  private syncedHead?: string;

  constructor(private opts: MockGitOptions = {}) {}

  clonePathFor(repo: RepoRef): string {
    return `/mock/clones/${repo.owner}/${repo.name}`;
  }
  async clone(repo: RepoRef, url: string, _opts?: CloneOptions): Promise<{ path: string }> {
    this.cloned.push({ repo, url });
    return { path: this.clonePathFor(repo) };
  }
  async fetchPullHead(): Promise<void> {}
  async sync(repo: RepoRef, branch: string): Promise<{ head: string }> {
    this.syncs.push({ repo, branch });
    // After a sync, HEAD advances to syncedHead (or stays at head if unset).
    this.syncedHead = this.opts.syncedHead ?? this.opts.head ?? 'a1b2c3d4';
    return { head: this.syncedHead };
  }
  async currentHead(): Promise<string> {
    return this.syncedHead ?? this.opts.head ?? 'a1b2c3d4';
  }
  async diffNameOnly(): Promise<string[]> {
    return this.opts.diffNameOnly ?? [];
  }
  async diff(): Promise<UnifiedDiff> {
    const raw =
      this.opts.diff ??
      'diff --git a/src/config.ts b/src/config.ts\n--- a/src/config.ts\n+++ b/src/config.ts\n@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,';
    return parseUnifiedDiff(raw);
  }
  async blame(): Promise<BlameLine[]> {
    return [{ line: 1, sha: 'a1b2c3d4', author: 'marisa.koch', date: '2026-06-01', summary: 'init' }];
  }
  async log(): Promise<GitCommit[]> {
    return [{ sha: 'a1b2c3d4', message: 'init', author: 'marisa.koch', date: '2026-06-01' }];
  }
  async readFile(_repo: RepoRef, path: string): Promise<string> {
    return this.opts.files?.[path] ?? '';
  }
}

// ---------- Mock CodeIndex ----------
export class MockCodeIndex implements CodeIndex {
  async grep(_repo: RepoRef, pattern: string): Promise<CodeMatch[]> {
    return [{ path: 'src/config.ts', line: 12, text: `match for ${pattern}` }];
  }
  async symbols(): Promise<CodeSymbol[]> {
    return [{ path: 'src/middleware/ratelimit.ts', name: 'rateLimit', kind: 'function', line: 25 }];
  }
  async references(_repo: RepoRef, symbol: string): Promise<CodeReference[]> {
    return [{ fromPath: 'src/api/public/index.ts', toSymbol: symbol, line: 23 }];
  }
}

// ---------- Mock Auth / Secrets ----------
export class MockAuthProvider implements AuthProvider {
  constructor(
    private user: AuthUser = { id: 'u1', email: 'you@local', name: 'You' },
    private workspace: AuthWorkspace = { id: 'w1', name: 'default' },
  ) {}
  async currentUser(): Promise<AuthUser> {
    return this.user;
  }
  async currentWorkspace(): Promise<AuthWorkspace> {
    return this.workspace;
  }
}

export class MockSecretsProvider implements SecretsProvider {
  constructor(private secrets: Partial<Record<string, string>> = {}) {}
  async get(key: SecretKey): Promise<string | undefined> {
    return this.secrets[key as string];
  }
}

export interface MockWebFetchOptions {
  pages?: Record<string, string>;
  fail?: Set<string>;
}

export class MockWebFetchClient implements WebFetchClient {
  calls: string[] = [];
  constructor(private opts: MockWebFetchOptions = {}) {}
  async fetchText(url: string): Promise<string> {
    this.calls.push(url);
    if (this.opts.fail?.has(url)) throw new Error(`MockWebFetchClient: forced failure for ${url}`);
    const page = this.opts.pages?.[url];
    if (page === undefined) throw new Error(`MockWebFetchClient: unknown URL ${url}`);
    return page;
  }
}

export class MockGitHubActionsClient implements GitHubActionsClient {
  repository = { id: 1, fullName: 'acme/repo' };
  /** Keyed by workflow file name (basename). */
  runs: Record<string, ActionsRun[]> = {};
  /** Keyed by run id. */
  artifacts: Record<number, ActionsArtifact[]> = {};
  /** Keyed by artifact id. */
  zips: Record<number, Uint8Array> = {};
  /** Keyed by PR number. */
  commits: Record<number, string[]> = {};
  calls: { method: string; args: unknown[] }[] = [];

  setRuns(workflowFile: string, runs: ActionsRun[]) { this.runs[workflowFile] = runs; }
  setArtifacts(runId: number, artifacts: ActionsArtifact[]) { this.artifacts[runId] = artifacts; }
  setZip(artifactId: number, zip: Uint8Array) { this.zips[artifactId] = zip; }
  setCommits(prNumber: number, shas: string[]) { this.commits[prNumber] = shas; }

  async getRepository(repo: ActionsRepoRef) {
    this.calls.push({ method: 'getRepository', args: [repo] });
    return this.repository;
  }
  async listWorkflowRuns(repo: ActionsRepoRef, workflowFile: string, perPage: number) {
    this.calls.push({ method: 'listWorkflowRuns', args: [repo, workflowFile, perPage] });
    return this.runs[workflowFile.split('/').pop() ?? workflowFile] ?? [];
  }
  async listRunArtifacts(repo: ActionsRepoRef, runId: number) {
    this.calls.push({ method: 'listRunArtifacts', args: [repo, runId] });
    return this.artifacts[runId] ?? [];
  }
  async downloadArtifactZip(repo: ActionsRepoRef, artifactId: number, maxBytes: number) {
    this.calls.push({ method: 'downloadArtifactZip', args: [repo, artifactId, maxBytes] });
    const zip = this.zips[artifactId];
    if (!zip) throw new Error(`MockGitHubActionsClient: no zip for artifact ${artifactId}`);
    if (zip.byteLength > maxBytes) throw new ArtifactTooLargeError(zip.byteLength, maxBytes);
    return zip;
  }
  async listPullCommitShas(repo: ActionsRepoRef, prNumber: number) {
    this.calls.push({ method: 'listPullCommitShas', args: [repo, prNumber] });
    return this.commits[prNumber] ?? [];
  }
}

export interface MockMasonCliOptions {
  status?: unknown;
  inbox?: unknown;
  peek?: Record<string, unknown>;
  /** Keyed by Epic key. A value that is an `Error` is thrown. */
  board?: Record<string, unknown>;
  /** Keyed by ticket key. A value that is an `Error` is thrown. */
  explain?: Record<string, unknown>;
  /** Keyed by `<key>/<child>/<file>`. */
  shots?: Record<string, Uint8Array>;
}

export class MockMasonCli implements MasonCli {
  calls: MasonReadCommand[] = [];
  /** Write commands in order, e.g. `approve ABC-1-2`, `run ABC-1`. */
  writes: string[] = [];
  /** Runs before each write; throw here to fail it. */
  onWrite: (cmd: string) => void | Promise<void> = () => {};
  /** Ends the running `run` with this result. */
  finishRun: (r: { exitCode: number | null; tail: string }) => void = () => {};
  constructor(private opts: MockMasonCliOptions = {}) {}
  async decide(itemId: string, reject: boolean, noDevdigest = false): Promise<void> {
    await this.write(`${reject ? 'reject' : 'approve'} ${itemId}${noDevdigest ? ' --no-devdigest' : ''}`);
  }

  /** What `prDecision` answers; default `{ ok: true }`. */
  prDecisionResult: Record<string, unknown> = { ok: true };
  async prDecision(cmd: MasonPrDecisionCommand): Promise<Record<string, unknown>> {
    await this.write(`${cmd.action} ${cmd.key} ${cmd.child}`);
    return this.prDecisionResult;
  }

  async ticketCommand(cmd: 'close' | 'reopen' | 'resume' | 'restart', key: string): Promise<void> {
    await this.write(`${cmd} ${key}`);
  }

  async startRun(key: string): Promise<MasonRunHandle> {
    await this.write(`run ${key}`);
    const done = new Promise<{ exitCode: number | null; tail: string }>((resolve) => (this.finishRun = resolve));
    return { done, cancel: () => this.finishRun({ exitCode: null, tail: '' }) };
  }

  async startTest(key: string, { child, note }: MasonTestBody): Promise<MasonRunHandle> {
    await this.write(`test ${key} ${child}${note ? ` --note ${note}` : ''}`);
    const done = new Promise<{ exitCode: number | null; tail: string }>((resolve) => (this.finishRun = resolve));
    return { done, cancel: () => this.finishRun({ exitCode: null, tail: '' }) };
  }

  async translate(text: string): Promise<string> {
    await this.write(`translate ${text}`);
    return `ru: ${text}`;
  }

  private async write(cmd: string): Promise<void> {
    this.writes.push(cmd);
    await this.onWrite(cmd);
  }

  async readTestShot(key: string, child: string, file: string): Promise<Uint8Array> {
    const bytes = this.opts.shots?.[`${key}/${child}/${file}`];
    if (!bytes) throw new NotFoundError('Screenshot not found');
    return bytes;
  }

  async read(cmd: MasonReadCommand): Promise<unknown> {
    this.calls.push(cmd);
    let value: unknown;
    if (cmd.cmd === 'status') value = this.opts.status;
    else if (cmd.cmd === 'inbox') value = this.opts.inbox;
    else if (cmd.cmd === 'peek') value = this.opts.peek?.[cmd.key];
    else if (cmd.cmd === 'board') value = this.opts.board?.[cmd.key];
    else value = this.opts.explain?.[cmd.key];
    if (value === undefined) throw new Error(`MockMasonCli: no canned value for ${cmd.cmd}`);
    if (value instanceof Error) throw value;
    return value;
  }
}
