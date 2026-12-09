import type { BlastRadiusResponse } from "@devdigest/shared/contracts/blast.js";
import type { BlastCaller } from "@devdigest/shared/contracts/brief.js";
import { githubBlobUrl } from "../../../../../../../../../lib/github-urls";

type CallerRepoInfo = Pick<BlastRadiusResponse, "repo_full_name" | "commit_sha">;

/** GitHub URL of the caller's line at the commit the index was built from. */
export function callerHref(data: CallerRepoInfo, caller: Pick<BlastCaller, "file" | "line">): string {
  return githubBlobUrl(data.repo_full_name, data.commit_sha, caller.file, caller.line);
}

/** `file:line` label of a caller. */
export function callerLabel(caller: Pick<BlastCaller, "file" | "line">): string {
  return `${caller.file}:${caller.line}`;
}
