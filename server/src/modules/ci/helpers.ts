import { createHash } from 'node:crypto';
import { CiTrigger, CiPostAs, type CiInstallationDetail } from '@devdigest/shared/contracts/ci-export.js';
import type { ciInstallations } from '../../db/schema.js';
import { CI_BRANCH } from './constants.js';

export type CiInstallationRow = typeof ciInstallations.$inferSelect;

const DEFAULT_TRIGGERS: CiTrigger[] = ['opened', 'synchronize', 'reopened'];

/** sha256 hex of the final workflow text (the text that was committed or zipped). */
export function workflowHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Version 1 for a new installation; +1 only when the workflow text changed (AC-25). */
export function nextWorkflowVersion(row: Pick<CiInstallationRow, 'workflowVersion' | 'workflowHash'> | undefined, hash: string): number {
  if (!row) return 1;
  return row.workflowHash === hash ? row.workflowVersion : row.workflowVersion + 1;
}

/** Unknown stored manifest hash (old row) or unknown current hash -> not flagged (AC-53). */
export function isOutOfDate(storedHash: string | null, currentHash: string | undefined): boolean {
  return !!storedHash && !!currentHash && storedHash !== currentHash;
}

/** Old rows have null columns and untyped jsonb: every field gets a safe fallback. */
export function toInstallationDto(row: CiInstallationRow, currentManifestHash?: string): CiInstallationDetail {
  const triggers = CiTrigger.array().safeParse(row.triggers);
  const postAs = CiPostAs.safeParse(row.postAs);
  return {
    id: row.id,
    agent_id: row.agentId,
    repo: row.repo,
    target_type: row.targetType,
    installed_at: row.installedAt.toISOString(),
    workflow_version: row.workflowVersion,
    post_as: postAs.success ? postAs.data : 'github_review',
    triggers: triggers.success && triggers.data.length > 0 ? triggers.data : DEFAULT_TRIGGERS,
    base: row.base ?? 'main',
    branch: row.branch ?? CI_BRANCH,
    pr_url: row.prUrl ?? null,
    manifest_hash: row.manifestHash ?? '',
    workflow_path: row.workflowPath ?? '',
    check_name: row.checkName ?? '',
    repository_id: row.repositoryId ?? null,
    updated_at: (row.updatedAt ?? row.installedAt).toISOString(),
    out_of_date: isOutOfDate(row.manifestHash, currentManifestHash),
  };
}
