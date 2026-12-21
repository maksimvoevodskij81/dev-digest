import {
  PERSONAL_MODEL_DEFAULTS,
  PersonalModels,
  WORK_MODEL_DEFAULTS,
  WorkModels,
  WorkOwners,
  type ForkCheck,
  type Provider,
  type WorkProfile,
} from '@devdigest/shared';
import {
  REASON_FORK_FAILED,
  REASON_FORK_PARENT_MATCH,
  REASON_FORK_PENDING,
  REASON_FORK_SOURCE_MATCH,
  REASON_FORK_SOURCE_UNKNOWN,
  REASON_FORK_UNKNOWN,
  PERSONAL_PROVIDER,
  REASON_OWNER_MATCH,
  WORK_PROVIDER,
} from './constants.js';

// Pure domain rules: no Fastify, no Drizzle, no I/O.

export type RepoSubject = {
  owner: string;
  fullName: string;
  forkParentOwner?: string | null;
  forkSourceOwner?: string | null;
  forkCheck?: ForkCheck;
  /**
   * A repo referenced in a PR body (owner/name#N), not a repo of the studio. Known in the DB -> its stored
   * fork info; unknown -> treated as not a fork (owner decision 2026-12-20, AC-2c), so a link to any public
   * repo does not move a personal PR to the work key.
   */
  ref?: boolean;
};

export type LlmTier = 'review' | 'cheap';

export type LlmContext = {
  workspaceId: string;
  /** `[]` = personal (manual eval cases, AC-19). */
  repos: RepoSubject[];
  model: string;
  tier: LlmTier;
};

export type LlmRoute = {
  profile: WorkProfile;
  provider: Provider;
  model: string;
  remappedFrom: { provider: string; model: string } | null;
  reason: string | null;
  /** True while `work_owners` is non-empty: personal routes are then locked to OpenRouter (AC-27). */
  enforced?: boolean;
};

export type Classification = { profile: WorkProfile; reason: string | null };

/** Trim, lowercase, drop blanks, dedupe (EC-1, EC-16). */
export function normalizeOwners(list: readonly string[] | null | undefined): string[] {
  const out = new Set<string>();
  for (const raw of list ?? []) {
    if (typeof raw !== 'string') continue;
    const v = raw.trim().toLowerCase();
    if (v) out.add(v);
  }
  return [...out];
}

/** Case- and whitespace-insensitive match against the owner list (AC-2). */
export function isWorkOwner(owner: string | null | undefined, owners: readonly string[]): boolean {
  if (!owner) return false;
  const o = owner.trim().toLowerCase();
  if (!o) return false;
  return normalizeOwners(owners).includes(o);
}

/** Which GitHub token a repo owner uses (AC-5). Empty owners -> personal (AC-4). */
export function tokenClassFor(owner: string, owners: readonly string[]): WorkProfile {
  return isWorkOwner(owner, owners) ? 'work' : 'personal';
}

/**
 * Classify one repo for LLM routing. Owner match wins; a fork whose parent matches is work;
 * pending / failed / unknown fork state is work with a reason (fail safe, AC-2a) as long as
 * the owner list is non-empty. Empty list -> personal always (AC-4).
 */
export function classifyRepo(subject: RepoSubject, owners: readonly string[]): Classification {
  if (normalizeOwners(owners).length === 0) return { profile: 'personal', reason: null };
  if (isWorkOwner(subject.owner, owners)) return { profile: 'work', reason: REASON_OWNER_MATCH };

  switch (subject.forkCheck) {
    case 'not_fork':
      return { profile: 'personal', reason: null };
    case 'fork':
      if (isWorkOwner(subject.forkParentOwner, owners)) {
        return { profile: 'work', reason: REASON_FORK_PARENT_MATCH };
      }
      // A fork with no recorded parent cannot be cleared: fail safe.
      if (!subject.forkParentOwner) return { profile: 'work', reason: REASON_FORK_UNKNOWN };
      // Fork of a fork: the root owner must be known and not work (AC-2b).
      if (isWorkOwner(subject.forkSourceOwner, owners)) {
        return { profile: 'work', reason: REASON_FORK_SOURCE_MATCH };
      }
      if (!subject.forkSourceOwner) return { profile: 'work', reason: REASON_FORK_SOURCE_UNKNOWN };
      return { profile: 'personal', reason: null };
    case 'pending':
      return { profile: 'work', reason: REASON_FORK_PENDING };
    case 'failed':
      return { profile: 'work', reason: REASON_FORK_FAILED };
    default:
      return { profile: 'work', reason: REASON_FORK_UNKNOWN };
  }
}

/** Any work repo makes the whole context work; empty list is personal (AC-19). */
export function combineProfiles(results: readonly Classification[]): Classification {
  const work = results.filter((r) => r.profile === 'work');
  if (work.length === 0) return { profile: 'personal', reason: null };
  return { profile: 'work', reason: work.find((r) => r.reason)?.reason ?? null };
}

/** AC-12/13/14/18: keep the model for anthropic, otherwise remap to the work default. */
export function mapRoute(input: {
  profile: WorkProfile;
  configured: { provider: Provider; model: string };
  tier: LlmTier;
  workModels: WorkModels;
  personalModels?: PersonalModels;
  enforced?: boolean;
  reason?: string | null;
}): LlmRoute {
  const { profile, configured, tier, workModels } = input;
  const reason = input.reason ?? null;
  const enforced = input.enforced ?? false;
  if (profile === 'personal') {
    if (!enforced) {
      return { profile, provider: configured.provider, model: configured.model, remappedFrom: null, reason };
    }
    // AC-28/29: while owners are set, personal runs only on OpenRouter.
    if (configured.provider === PERSONAL_PROVIDER) {
      return { profile, provider: PERSONAL_PROVIDER, model: configured.model, remappedFrom: null, reason, enforced };
    }
    const personalModels = input.personalModels ?? PERSONAL_MODEL_DEFAULTS;
    return {
      profile,
      provider: PERSONAL_PROVIDER,
      model: personalModels[tier],
      remappedFrom: { provider: configured.provider, model: configured.model },
      reason,
      enforced,
    };
  }
  if (configured.provider === WORK_PROVIDER) {
    return { profile, provider: WORK_PROVIDER, model: configured.model, remappedFrom: null, reason };
  }
  return {
    profile,
    provider: WORK_PROVIDER,
    model: workModels[tier],
    remappedFrom: { provider: configured.provider, model: configured.model },
    reason,
  };
}

/** Parse raw settings values; bad or missing values fall back to defaults (empty owners, Claude models). */
export function parseWorkSettings(raw: { owners?: unknown; models?: unknown; personalModels?: unknown }): {
  owners: string[];
  models: WorkModels;
  personalModels: PersonalModels;
} {
  const o = WorkOwners.safeParse(raw.owners ?? []);
  const m = WorkModels.safeParse(raw.models);
  const pm = PersonalModels.safeParse(raw.personalModels);
  return {
    owners: o.success ? normalizeOwners(o.data) : [],
    models: m.success ? m.data : { ...WORK_MODEL_DEFAULTS },
    personalModels: pm.success ? pm.data : { ...PERSONAL_MODEL_DEFAULTS },
  };
}
