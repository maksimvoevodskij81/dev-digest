import type { Container } from '../../platform/container.js';
import type { UnifiedDiff } from '@devdigest/shared';
import { parseUnifiedDiff } from '../../adapters/git/diff-parser.js';
import * as schema from '../../db/schema.js';
import type { ReviewRepository, PullRow } from './repository.js';

/**
 * Load the unified diff for a PR. Prefers a real `git diff base...head`, then the
 * files GitHub has now, then the persisted pr_files patches (offline / seeded data).
 * Only the PR page writes pr_files, so for a PR nobody opened they are missing or old.
 */
export async function loadDiff(
  container: Container,
  repo: ReviewRepository,
  workspaceId: string,
  pull: PullRow,
  repoRow: typeof schema.repos.$inferSelect,
): Promise<UnifiedDiff> {
  try {
    const diff = await container.git.diff(
      { owner: repoRow.owner, name: repoRow.name },
      pull.base,
      pull.headSha,
    );
    if (diff.files.length > 0) return diff;
  } catch {
    /* no clone, or the head commit is not in it: ask GitHub */
  }
  try {
    const gh = await container.github(repoRow.owner);
    const { files } = await gh.getPullRequest({ owner: repoRow.owner, name: repoRow.name }, pull.number);
    if (files.length > 0) return diffFromPatches(files);
  } catch {
    /* no token or offline: fall through to pr_files */
  }
  return diffFromPrFiles(repo, pull.id);
}

/** Reconstruct a UnifiedDiff from persisted pr_files patches. */
export async function diffFromPrFiles(repo: ReviewRepository, prId: string): Promise<UnifiedDiff> {
  return diffFromPatches(await repo.getPrFiles(prId));
}

function diffFromPatches(files: { path: string; patch?: string | null }[]): UnifiedDiff {
  const parts: string[] = [];
  for (const f of files) {
    if (!f.patch) continue;
    parts.push(`diff --git a/${f.path} b/${f.path}`);
    parts.push(`--- a/${f.path}`);
    parts.push(`+++ b/${f.path}`);
    parts.push(f.patch);
  }
  return parseUnifiedDiff(parts.join('\n'));
}
