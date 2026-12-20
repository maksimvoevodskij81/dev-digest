import type {
  AuthProvider,
  SecretsProvider,
  GitHubClient,
  GitClient,
  CodeIndex,
  Embedder,
  LLMProvider,
} from '@devdigest/shared';
import type { WebFetchClient } from '@devdigest/shared/contracts/web-fetch.js';
import type { MasonCli } from '@devdigest/shared/contracts/mason.js';
import type { AppConfig } from './config.js';
import type { Db } from '../db/client.js';
import { JobRunner } from './jobs.js';
import { runBus, type RunBus } from './sse.js';
import { LocalSecretsProvider } from '../adapters/secrets/local.js';
import { LocalNoAuthProvider } from '../adapters/auth/local.js';
import { OctokitGitHubClient } from '../adapters/github/octokit.js';
import { OctokitGitHubActionsClient } from '../adapters/github/actions.js';
import type { GitHubActionsClient } from '@devdigest/shared/contracts/ci-export.js';
import { ProcessMasonCli } from '../adapters/mason/index.js';
import { GuardedWebFetchClient } from '../adapters/http/web-fetch.js';
import { SimpleGitClient } from '../adapters/git/simple-git.js';
import { RipgrepCodeIndex } from '../adapters/codeindex/ripgrep.js';
import { OpenAIProvider } from '../adapters/llm/openai.js';
import { AnthropicProvider } from '../adapters/llm/anthropic.js';
import { OpenAIEmbedder } from '../adapters/embedder/openai.js';
import { OpenRouterProvider } from '@devdigest/reviewer-core';
import { estimateCost } from '../adapters/llm/pricing.js';
import { PriceBook } from './price-book.js';
import { ConfigError, PersonalProfileViolationError, WorkConfigError, WorkProfileViolationError } from './errors.js';
import { WorkProfileService } from '../modules/work-profile/service.js';
import { PERSONAL_PROVIDER } from '../modules/work-profile/constants.js';
import {
  NO_REPO_DATA,
  RoutedLlmProvider,
  isRoutingContext,
  withRoute,
  type LlmContext,
  type LlmRoute,
  type NoRepoData,
} from './llm-routing.js';
import { AgentsRepository } from '../modules/agents/repository.js';
import { ReviewRepository } from '../modules/reviews/repository.js';
import { SkillsRepository } from '../modules/skills/repository.js';
import type { RepoIntel } from '../modules/repo-intel/types.js';
import { RepoIntelService } from '../modules/repo-intel/service.js';
import { type DepGraph, DepCruiseGraph } from '../adapters/depgraph/index.js';
import { type Tokenizer, TiktokenTokenizer } from '../adapters/tokenizer/index.js';

/**
 * DI container. One per app instance. Holds config, db, the JobRunner,
 * the SSE bus, and lazily-constructed adapters resolved through SecretsProvider.
 *
 * Tests construct a container with `overrides` to inject mock adapters; the
 * Services depend on these interfaces, not the concrete classes.
 */
export interface ContainerOverrides {
  secrets?: SecretsProvider;
  auth?: AuthProvider;
  github?: GitHubClient;
  githubActions?: GitHubActionsClient;
  /** Work-profile service (tests inject a fake; default is built from `db`). */
  workProfile?: Pick<WorkProfileService, 'tokenClassFor' | 'classify' | 'resolveRoute'> & Partial<WorkProfileService>;
  /** Build a GitHub client for a token (tests record the token it was built with). */
  githubFactory?: (token: string) => GitHubClient;
  githubActionsFactory?: (token: string) => GitHubActionsClient;
  git?: GitClient;
  codeIndex?: CodeIndex;
  embedder?: Embedder;
  /** Pre-built providers by id (skip key lookup). */
  llm?: Partial<Record<'openai' | 'anthropic' | 'openrouter', LLMProvider>>;
  /** repo-intel facade (T1.1+) — tests inject mock RepoIntel implementations. */
  repoIntel?: RepoIntel;
  /** repo-intel T3 adapters — only the indexer pipeline reads these. */
  depgraph?: DepGraph;
  tokenizer?: Tokenizer;
  /** Guarded outbound HTTP for the intent layer (tests inject MockWebFetchClient). */
  webFetch?: WebFetchClient;
  /** Mason flow-engine CLI (read-only). Tests inject MockMasonCli. */
  masonCli?: MasonCli;
}

type TokenClass = 'personal' | 'work';

export class Container {
  readonly config: AppConfig;
  readonly db: Db;
  readonly secrets: SecretsProvider;
  readonly auth: AuthProvider;
  readonly jobs: JobRunner;
  readonly runBus: RunBus;

  private _git?: GitClient;
  private githubCache = new Map<TokenClass, GitHubClient>();
  private githubActionsCache = new Map<TokenClass, GitHubActionsClient>();
  private _workProfile?: WorkProfileService;
  private _codeIndex?: CodeIndex;
  private _embedder?: Embedder;
  private _webFetch?: WebFetchClient;
  private _masonCli?: MasonCli;
  private llmCache = new Map<string, LLMProvider>();

  // Shared repositories for cross-cutting entities (agents, reviews/pulls,
  // runs). Constructed here, in the composition root, so consuming modules use
  // `container.agentsRepo` instead of reaching into another module's folder.
  private _agentsRepo?: AgentsRepository;
  private _reviewRepo?: ReviewRepository;
  private _skillsRepo?: SkillsRepository;
  private _repoIntel?: RepoIntel;
  private _depgraph?: DepGraph;
  private _tokenizer?: Tokenizer;
  private _priceBook?: PriceBook;

  constructor(config: AppConfig, db: Db, private overrides: ContainerOverrides = {}) {
    this.config = config;
    this.db = db;
    this.secrets = overrides.secrets ?? new LocalSecretsProvider(config.secretsPath);
    this.auth = overrides.auth ?? new LocalNoAuthProvider(db);
    this.runBus = runBus;
    this.jobs = new JobRunner(db);
  }

  get git(): GitClient {
    if (this.overrides.git) return this.overrides.git;
    this._git ??= new SimpleGitClient(this.config.cloneDir, {
      getToken: (repo) => this.gitTokenFor(repo.owner),
    });
    return this._git;
  }

  get masonCli(): MasonCli {
    if (this.overrides.masonCli) return this.overrides.masonCli;
    this._masonCli ??= new ProcessMasonCli({ cliPath: this.config.masonCliPath });
    return this._masonCli;
  }

  get webFetch(): WebFetchClient {
    if (this.overrides.webFetch) return this.overrides.webFetch;
    this._webFetch ??= new GuardedWebFetchClient();
    return this._webFetch;
  }

  get agentsRepo(): AgentsRepository {
    return (this._agentsRepo ??= new AgentsRepository(this.db));
  }

  get skillsRepo(): SkillsRepository {
    return (this._skillsRepo ??= new SkillsRepository(this.db));
  }

  get reviewRepo(): ReviewRepository {
    return (this._reviewRepo ??= new ReviewRepository(this.db));
  }

  get codeIndex(): CodeIndex {
    if (this.overrides.codeIndex) return this.overrides.codeIndex;
    this._codeIndex ??= new RipgrepCodeIndex(this.git);
    return this._codeIndex;
  }

  /**
   * The repo-intel facade (T1.1). All higher-level features (reviews,
   * blast/onboarding migrations, phantom-gate) code against this interface.
   * Tests inject a mock via `ContainerOverrides.repoIntel`.
   */
  get repoIntel(): RepoIntel {
    if (this.overrides.repoIntel) return this.overrides.repoIntel;
    this._repoIntel ??= new RepoIntelService(this);
    return this._repoIntel;
  }

  /** Import-graph builder (dependency-cruiser). T3 indexer pipeline only. */
  get depgraph(): DepGraph {
    if (this.overrides.depgraph) return this.overrides.depgraph;
    this._depgraph ??= new DepCruiseGraph();
    return this._depgraph;
  }

  /** Token counter (js-tiktoken) for the repo-map budget search. */
  get tokenizer(): Tokenizer {
    if (this.overrides.tokenizer) return this.overrides.tokenizer;
    this._tokenizer ??= new TiktokenTokenizer();
    return this._tokenizer;
  }

  /**
   * Live OpenRouter pricing for cost attribution. The lister builds a bare
   * OpenRouter provider just for `/models` (no estimator needed) and degrades to
   * `[]` when no key is configured; the static `estimateCost` table is the
   * fallback for OpenAI/Anthropic and a cold/cold-failed cache.
   */
  get priceBook(): PriceBook {
    this._priceBook ??= new PriceBook(async () => {
      try {
        const key = await this.secrets.get('OPENROUTER_API_KEY');
        if (!key) return [];
        return await new OpenRouterProvider(key).listModels();
      } catch {
        return [];
      }
    }, estimateCost);
    return this._priceBook;
  }

  /** Work-profile service (owner lists, token class, routes). Built lazily like repoIntel. */
  get workProfile(): NonNullable<ContainerOverrides['workProfile']> {
    if (this.overrides.workProfile) return this.overrides.workProfile;
    this._workProfile ??= new WorkProfileService(this.db);
    return this._workProfile;
  }

  /**
   * GitHub token for a repo owner. Work owner -> GITHUB_TOKEN_WORK, never falling back to the
   * personal token (AC-11). Everything else (and empty owner list, AC-4) -> GITHUB_TOKEN.
   * Error messages name the secret, never its value.
   */
  async githubTokenFor(owner: string): Promise<string> {
    const cls = await this.workProfile.tokenClassFor(owner);
    return this.tokenForClass(cls);
  }

  /** Same rule for git; personal keeps today's behaviour (no token -> unauthenticated). */
  async gitTokenFor(owner: string): Promise<string | undefined> {
    const cls = await this.workProfile.tokenClassFor(owner);
    if (cls === 'work') return this.tokenForClass('work');
    return this.secrets.get('GITHUB_TOKEN');
  }

  private async tokenForClass(cls: TokenClass): Promise<string> {
    if (cls === 'work') {
      const work = await this.secrets.get('GITHUB_TOKEN_WORK');
      if (!work) throw new WorkConfigError('GITHUB_TOKEN_WORK');
      return work;
    }
    const token = await this.secrets.get('GITHUB_TOKEN');
    if (!token) throw new ConfigError('GITHUB_TOKEN is not configured');
    return token;
  }

  private async classFor(owner: string): Promise<TokenClass> {
    return this.workProfile.tokenClassFor(owner);
  }

  /** `owner` is required: the token class (personal / work) is chosen by the repo owner. */
  async github(owner: string): Promise<GitHubClient> {
    if (this.overrides.github) return this.overrides.github;
    return this.githubForClass(await this.classFor(owner));
  }

  async githubActions(owner: string): Promise<GitHubActionsClient> {
    if (this.overrides.githubActions) return this.overrides.githubActions;
    const cls = await this.classFor(owner);
    const cached = this.githubActionsCache.get(cls);
    if (cached) return cached;
    const token = await this.tokenForClass(cls);
    const client = this.overrides.githubActionsFactory?.(token) ?? new OctokitGitHubActionsClient(token);
    this.githubActionsCache.set(cls, client);
    return client;
  }

  /** One cached client per token class (AC-9). For Settings test-connection and `github(owner)`. */
  async githubForClass(cls: TokenClass): Promise<GitHubClient> {
    if (this.overrides.github) return this.overrides.github;
    const cached = this.githubCache.get(cls);
    if (cached) return cached;
    const token = await this.tokenForClass(cls);
    const client = this.overrides.githubFactory?.(token) ?? new OctokitGitHubClient(token);
    this.githubCache.set(cls, client);
    return client;
  }

  /**
   * Resolve an LLM provider by id. With NO_REPO_DATA it is the plain,
   * cached provider. With a repo context the work profile decides the route; the guard
   * runs before any adapter is built or any override is looked up (AC-16).
   */
  async llm(
    id: 'openai' | 'anthropic' | 'openrouter',
    ctx: LlmContext | NoRepoData,
  ): Promise<LLMProvider> {
    if (!isRoutingContext(ctx)) return this.plainLlm(id);
    const route = await this.routeFor({ provider: id, model: ctx.model }, ctx);
    if (route.profile === 'work' && route.provider !== 'anthropic') {
      throw withRoute(
        new WorkProfileViolationError(
          `Work repo data may only go to Anthropic, not "${route.provider}"${subjectsNote(ctx)}`,
          { provider: route.provider },
        ),
        route,
      );
    }
    if (route.profile === 'personal' && route.enforced && route.provider !== PERSONAL_PROVIDER) {
      throw withRoute(
        new PersonalProfileViolationError(
          `Personal repo data may only go to OpenRouter while work owners are set, not "${route.provider}"${subjectsNote(ctx)}`,
          { provider: route.provider },
        ),
        route,
      );
    }
    if (route.profile === 'personal' && route.enforced && !this.overrides.llm?.openrouter) {
      if (!(await this.secrets.get('OPENROUTER_API_KEY'))) {
        throw withRoute(
          new WorkConfigError(
            'OPENROUTER_API_KEY',
            `OPENROUTER_API_KEY is not configured; ${subjectsNote(ctx, false)} is a personal repo`,
          ),
          route,
        );
      }
    }
    if (route.profile === 'work' && !this.overrides.llm?.[route.provider]) {
      if (!(await this.secrets.get('ANTHROPIC_API_KEY'))) {
        throw withRoute(
          new WorkConfigError(
            'ANTHROPIC_API_KEY',
            `ANTHROPIC_API_KEY is not configured; ${subjectsNote(ctx, false)} is a work repo`,
          ),
          route,
        );
      }
    }
    let inner: LLMProvider;
    try {
      inner = await this.plainLlm(route.provider);
    } catch (e) {
      throw withRoute(e, route);
    }
    return new RoutedLlmProvider(inner, route);
  }

  private async routeFor(
    configured: { provider: LlmRoute['provider']; model: string },
    ctx: LlmContext,
  ): Promise<LlmRoute> {
    return this.workProfile.resolveRoute(configured, ctx);
  }

  private async plainLlm(id: 'openai' | 'anthropic' | 'openrouter'): Promise<LLMProvider> {
    const injected = this.overrides.llm?.[id];
    if (injected) return injected;
    const cached = this.llmCache.get(id);
    if (cached) return cached;
    const provider = await this.buildLlm(id);
    this.llmCache.set(id, provider);
    return provider;
  }

  /**
   * S11 (security hardening) — a provider built from a CANDIDATE key,
   * neither read from nor written to the secrets store and not cached. Used
   * by "Test connection" so a typo is verified before it can overwrite a
   * working key.
   */
  async llmWithKey(id: 'openai' | 'anthropic' | 'openrouter', key: string): Promise<LLMProvider> {
    const injected = this.overrides.llm?.[id];
    if (injected) return injected;
    return this.buildLlm(id, key);
  }

  /** S11 — a GitHub client for a candidate token, not persisted or cached. */
  githubWithToken(token: string): GitHubClient {
    return this.overrides.github ?? new OctokitGitHubClient(token);
  }

  private async buildLlm(
    id: 'openai' | 'anthropic' | 'openrouter',
    keyOverride?: string,
  ): Promise<LLMProvider> {
    if (id === 'openai') {
      const key = keyOverride ?? (await this.secrets.get('OPENAI_API_KEY'));
      if (!key) throw new ConfigError('OPENAI_API_KEY is not configured');
      return new OpenAIProvider(key);
    }
    if (id === 'openrouter') {
      // Single OpenRouter provider lives in reviewer-core (shared with the CI
      // runner); inject the PriceBook so cost attribution uses LIVE OpenRouter
      // prices (with the static table as a fallback) rather than a hardcoded one.
      const key = keyOverride ?? (await this.secrets.get('OPENROUTER_API_KEY'));
      if (!key) throw new ConfigError('OPENROUTER_API_KEY is not configured');
      return new OpenRouterProvider(key, {
        estimateCost: (model, tokensIn, tokensOut) =>
          this.priceBook.estimate(model, tokensIn, tokensOut),
      });
    }
    const key = keyOverride ?? (await this.secrets.get('ANTHROPIC_API_KEY'));
    if (!key) throw new ConfigError('ANTHROPIC_API_KEY is not configured');
    return new AnthropicProvider(key);
  }

  async embedder(ctx: LlmContext | NoRepoData): Promise<Embedder> {
    // Embeddings go to OpenAI, which work repo data must never reach (AC-16, EC-13).
    // Checked before the override lookup so tests cannot bypass the guard.
    if (isRoutingContext(ctx)) {
      const route = await this.routeFor({ provider: 'openai', model: ctx.model }, ctx);
      if (route.profile === 'work') {
        throw withRoute(
          new WorkProfileViolationError(
            `Embeddings are not allowed for work repo data${subjectsNote(ctx)}`,
            { provider: 'openai' },
          ),
          route,
        );
      }
      // Mirror guard: embeddings are OpenAI, personal data is OpenRouter-only while owners are set (AC-31).
      if (route.profile === 'personal' && route.enforced) {
        throw withRoute(
          new PersonalProfileViolationError(
            `Embeddings are not allowed for personal repo data while work owners are set${subjectsNote(ctx)}`,
            { provider: 'openai' },
          ),
          route,
        );
      }
    }
    // Injected embedders (tests) always win. Otherwise embeddings are gated by
    // config: when disabled we throw BEFORE constructing the OpenAI client, so
    // the app makes ZERO OpenAI requests. All callers wrap this in try/catch and
    // degrade gracefully (memory/RAG simply returns no hits).
    if (this.overrides.embedder) return this.overrides.embedder;
    if (!this.config.embeddingsEnabled) {
      throw new ConfigError('Embeddings are disabled (set EMBEDDINGS_ENABLED=true to enable memory/RAG)');
    }
    if (this._embedder) return this._embedder;
    const openai = await this.llm('openai', NO_REPO_DATA);
    this._embedder = new OpenAIEmbedder(openai);
    return this._embedder;
  }

  /**
   * Drop cached provider clients so the next resolve picks up changed secrets.
   * Call after persisting a new API key/PAT via SecretsProvider.set.
   */
  invalidateSecretCaches(): void {
    this.llmCache.clear();
    this.githubCache.clear();
    this.githubActionsCache.clear();
    this._embedder = undefined;
  }
}

/** " (owner/name, ...)" for messages; `parens=false` gives the bare list. */
function subjectsNote(ctx: LlmContext, parens = true): string {
  const names = ctx.repos.map((r) => r.fullName).join(', ') || 'repo';
  return parens ? ` (${names})` : names;
}
