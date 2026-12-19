import type { GitClient, GitHubClient, RepoRef } from '@devdigest/shared';
import type { WebFetchClient } from '@devdigest/shared/contracts/web-fetch.js';
import { MAX_ISSUE_BODY_CHARS, REFERENCE_BUDGET_CHARS } from './constants.js';
import {
  applyReferenceBudget,
  isSafeRepoPath,
  urlForLog,
  type ParsedRef,
  type ResolvedReference,
} from './helpers.js';

/** pino-compatible logger subset. */
export interface IntentLog {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
}

export interface ResolveReferencesDeps {
  repo: RepoRef;
  git: GitClient;
  github: GitHubClient | null;
  /** Client for a ref's own owner (token by owner); falls back to `github` when absent. */
  githubFor?: (owner: string) => Promise<GitHubClient | null>;
  webFetch: WebFetchClient | null;
  log?: IntentLog;
}

function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function formatIssue(title: string, body: string | null | undefined): string {
  const text = (body ?? '').trim().slice(0, MAX_ISSUE_BODY_CHARS);
  return text ? `${title}\n\n${text}` : title;
}

async function resolveOne(ref: ParsedRef, deps: ResolveReferencesDeps): Promise<ResolvedReference | null> {
  const { repo, git, webFetch, log } = deps;
  switch (ref.kind) {
    case 'repo-file': {
      if (!isSafeRepoPath(ref.path)) return null;
      const content = await git.readFile(repo, ref.path);
      if (!content || !content.trim()) return null;
      return { kind: 'repo-file', source: ref.path, content };
    }
    case 'github': {
      const github = deps.githubFor ? await deps.githubFor(ref.owner) : deps.github;
      if (!github) return null;
      const target: RepoRef = { ...repo, owner: ref.owner, name: ref.name };
      const source = `${ref.owner}/${ref.name}#${ref.number}`;
      try {
        const issue = await github.getIssue(target, ref.number);
        return { kind: 'github', source, content: formatIssue(issue.title, issue.body) };
      } catch {
        const pr = await github.getPullRequest(target, ref.number);
        return { kind: 'github', source, content: formatIssue(pr.title, pr.body) };
      }
    }
    case 'url': {
      if (!webFetch) {
        log?.info({ url: urlForLog(ref.url) }, 'intent: web fetch unavailable, url reference skipped');
        return null;
      }
      const content = await webFetch.fetchText(ref.url);
      if (!content || !content.trim()) return null;
      return { kind: 'url', source: ref.url, content };
    }
  }
}

/** Best-effort: each reference is resolved in isolation; failures are logged and skipped. Never throws. */
export async function resolveReferences(
  refs: ParsedRef[],
  deps: ResolveReferencesDeps,
): Promise<{ refs: ResolvedReference[]; truncated: boolean }> {
  const { log } = deps;
  const resolved: ResolvedReference[] = [];
  for (const ref of refs) {
    try {
      const r = await resolveOne(ref, deps);
      if (r) resolved.push(r);
    } catch (e) {
      const target = ref.kind === 'repo-file' ? ref.path : ref.kind === 'url' ? urlForLog(ref.url) : `${ref.owner}/${ref.name}#${ref.number}`;
      try {
        log?.warn({ kind: ref.kind, target, error: errMessage(e) }, 'intent: reference skipped');
      } catch {
        /* logging must not break resolution */
      }
    }
  }

  const budgeted = applyReferenceBudget(resolved, REFERENCE_BUDGET_CHARS);
  if (budgeted.truncated) {
    try {
      log?.info(
        { budget: REFERENCE_BUDGET_CHARS, droppedCount: budgeted.droppedCount },
        'intent: references truncated to fit the budget',
      );
    } catch {
      /* ignore */
    }
  }
  return { refs: budgeted.refs, truncated: budgeted.truncated };
}
