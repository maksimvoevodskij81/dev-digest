import type {
  CompletionRequest,
  CompletionResult,
  LLMProvider,
  ModelInfo,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';
import type { LlmContext, LlmRoute } from '../modules/work-profile/helpers.js';

export type {
  LlmContext,
  LlmRoute,
  LlmTier,
  RepoSubject,
} from '../modules/work-profile/helpers.js';

/** Marker ctx: no repo data is sent (list models, test connection). Never routed. */
export const NO_REPO_DATA: unique symbol = Symbol('NO_REPO_DATA');
export type NoRepoData = typeof NO_REPO_DATA;

export function isRoutingContext(ctx: LlmContext | NoRepoData | undefined): ctx is LlmContext {
  return typeof ctx === 'object' && ctx !== null;
}

const providerRoutes = new WeakMap<object, LlmRoute>();
const errorRoutes = new WeakMap<object, LlmRoute>();

/** The route a provider returned by `container.llm(id, ctx)` was resolved with. */
export function routeOf(p: LLMProvider): LlmRoute | undefined {
  return providerRoutes.get(p);
}

/** The route attached to an error thrown by the guard or by a routed provider call. */
export function routeOfError(e: unknown): LlmRoute | undefined {
  return typeof e === 'object' && e !== null ? errorRoutes.get(e) : undefined;
}

/** Attach the route to an error (objects only) and return it for `throw`. */
export function withRoute<E>(e: E, route: LlmRoute): E {
  if (typeof e === 'object' && e !== null && !errorRoutes.has(e)) errorRoutes.set(e, route);
  return e;
}

/**
 * Wraps a provider with the resolved route: replaces `model` with the route model on
 * remapped / work routes, and tags errors with the route. Personal routes keep the
 * caller's model. `id` is the inner provider id (`anthropic` for work routes).
 */
export class RoutedLlmProvider implements LLMProvider {
  readonly id: LLMProvider['id'];

  constructor(
    private inner: LLMProvider,
    readonly route: LlmRoute,
  ) {
    this.id = inner.id;
    providerRoutes.set(this, route);
  }

  private model(requested: string): string {
    return this.route.profile === 'work' || this.route.remappedFrom ? this.route.model : requested;
  }

  private async guarded<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      throw withRoute(e, this.route);
    }
  }

  listModels(): Promise<ModelInfo[]> {
    return this.guarded(() => this.inner.listModels());
  }

  complete(req: CompletionRequest): Promise<CompletionResult> {
    return this.guarded(() => this.inner.complete({ ...req, model: this.model(req.model) }));
  }

  completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    return this.guarded(() =>
      this.inner.completeStructured({ ...req, model: this.model(req.model) }),
    );
  }

  embed(texts: string[]): Promise<number[][]> {
    return this.guarded(() => this.inner.embed(texts));
  }
}
