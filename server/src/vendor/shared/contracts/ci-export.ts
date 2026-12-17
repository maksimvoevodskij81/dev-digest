/**
 * Export-to-CI contracts (feature B). A new file on purpose: `eval-ci.ts` is never edited.
 * Import by path (`@devdigest/shared/contracts/ci-export.js`); the shared barrel is untouched.
 * Identical copy lives in client/src/vendor/shared/contracts/ci-export.ts.
 * Imports only names present in BOTH copies of `eval-ci.ts` (the client has no AgentManifest).
 */
import { z } from 'zod';
import { CiInstallation, CiRun, CiResultArtifact, CiExportInput, CiFile } from './eval-ci.js';

export const CiTrigger = z.enum(['opened', 'synchronize', 'reopened']);
export type CiTrigger = z.infer<typeof CiTrigger>;

export const CiPostAs = z.enum(['github_review', 'pr_comment', 'none']);
export type CiPostAs = z.infer<typeof CiPostAs>;

/** Body of `POST /agents/:id/ci/preview` and `/ci/export`. */
export const CiExportRequest = CiExportInput.extend({
  triggers: z.array(CiTrigger).min(1).default(['opened', 'synchronize']),
  post_as: CiPostAs.default('github_review'),
  workflow_text: z.string().max(65_536).nullish(),
});
export type CiExportRequest = z.infer<typeof CiExportRequest>;
export type CiExportRequestBody = z.input<typeof CiExportRequest>;

export const CiExportPreview = z.object({
  files: z.array(CiFile),
  workflow_path: z.string(),
  check_name: z.string(),
  manifest_hash: z.string(),
  runner_bytes: z.number(),
});
export type CiExportPreview = z.infer<typeof CiExportPreview>;

export const CiInstallationDetail = CiInstallation.extend({
  workflow_version: z.number().int(),
  post_as: CiPostAs,
  triggers: z.array(CiTrigger),
  base: z.string(),
  branch: z.string(),
  pr_url: z.string().nullable(),
  manifest_hash: z.string(),
  workflow_path: z.string(),
  check_name: z.string(),
  repository_id: z.number().nullable(),
  updated_at: z.string(),
  out_of_date: z.boolean(),
});
export type CiInstallationDetail = z.infer<typeof CiInstallationDetail>;

export const CiExportResult = z.object({
  installation: CiInstallationDetail,
  files: z.array(CiFile),
  pr_url: z.string().nullable(),
  zip_base64: z.string().nullable(),
});
export type CiExportResult = z.infer<typeof CiExportResult>;

/** What the runner writes (`devdigest-result.json`). New fields are optional: old artifacts still parse. */
export const CiResultArtifactV2 = CiResultArtifact.extend({
  repository_id: z.number().int().optional(),
  repository: z.string().optional(),
  commit_sha: z.string().optional(),
  run_id: z.number().int().optional(),
  run_attempt: z.number().int().optional(),
  run_url: z.string().optional(),
  manifest_version: z.string().optional(),
  verdict: z.string().optional(),
  runner_version: z.string().optional(),
  model: z.string().optional(),
});
export type CiResultArtifactV2 = z.infer<typeof CiResultArtifactV2>;

/** What the ingest accepts: the identity fields are mandatory. */
export const CiResultArtifactStrict = CiResultArtifactV2.required({
  repository_id: true,
  repository: true,
  commit_sha: true,
  run_id: true,
  run_attempt: true,
  run_url: true,
  manifest_version: true,
});
export type CiResultArtifactStrict = z.infer<typeof CiResultArtifactStrict>;

export const CiRunDetail = CiRun.extend({
  repo: z.string(),
  commit_sha: z.string(),
  verdict: z.string().nullable(),
  agent_run_id: z.string().nullable(),
  agent_id: z.string().nullable(),
  manifest_version: z.string().nullable(),
  model: z.string().nullable(),
  pr_id: z.string().nullable(),
  run_attempt: z.number().int().nullable(),
});
export type CiRunDetail = z.infer<typeof CiRunDetail>;

export const CiRunsQuery = z.object({
  repo: z.string().optional(),
  agent_id: z.string().uuid().optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(50).default(50),
});
export type CiRunsQuery = z.infer<typeof CiRunsQuery>;

export const CiRunsPage = z.object({
  items: z.array(CiRunDetail),
  next_offset: z.number().int().nullable(),
});
export type CiRunsPage = z.infer<typeof CiRunsPage>;

export const CiRefreshResult = z.object({
  ingested: z.number().int(),
  duplicates: z.number().int(),
  rejected: z.array(
    z.object({ run_id: z.number().int(), code: z.union([z.literal(413), z.literal(422)]), reason: z.string() }),
  ),
});
export type CiRefreshResult = z.infer<typeof CiRefreshResult>;

// ---- Port: GitHub Actions API (pull ingest). Plain TS, no zod. ----

/** Re-declared locally: this file must not import `adapters.ts` (it differs between copies). */
export type RepoRef = { owner: string; name: string };

export type ActionsRun = {
  id: number;
  runAttempt: number;
  headSha: string;
  repositoryId: number;
  htmlUrl: string;
  event: string;
  status: string | null;
  conclusion: string | null;
  pullRequestNumbers: number[];
  createdAt: string;
};

export type ActionsArtifact = { id: number; name: string; sizeInBytes: number; expired: boolean };

export interface GitHubActionsClient {
  getRepository(repo: RepoRef): Promise<{ id: number; fullName: string }>;
  listWorkflowRuns(repo: RepoRef, workflowFile: string, perPage: number): Promise<ActionsRun[]>;
  listRunArtifacts(repo: RepoRef, runId: number): Promise<ActionsArtifact[]>;
  downloadArtifactZip(repo: RepoRef, artifactId: number, maxBytes: number): Promise<Uint8Array>;
  listPullCommitShas(repo: RepoRef, prNumber: number): Promise<string[]>;
}
