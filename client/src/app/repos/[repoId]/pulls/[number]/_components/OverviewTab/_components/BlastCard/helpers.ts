import type { BlastRadiusResponse } from "@devdigest/shared/contracts/blast.js";
import type { BlastCaller } from "@devdigest/shared/contracts/brief.js";
import { githubBlobUrl } from "../../../../../../../../../lib/github-urls";

type CallerRepoInfo = Pick<BlastRadiusResponse, "repo_full_name" | "commit_sha">;

/** GitHub URL of the caller's line at the commit the index was built from. */
export function callerHref(data: CallerRepoInfo, caller: Pick<BlastCaller, "file" | "line">): string {
  return githubBlobUrl(data.repo_full_name, data.commit_sha, caller.file, caller.line);
}

/** Short `folder/file:line` label of a caller; the full path is in the tooltip. */
export function callerLabel(caller: Pick<BlastCaller, "file" | "line">): string {
  return `${caller.file.split("/").slice(-2).join("/")}:${caller.line}`;
}

// a test folder or project (test, __tests__, Shop.UnitTests, e2e), a.test.ts / a.spec.ts, or C# FooTests.cs
const TEST_FILE = /(^|\/)(tests?|__tests__|e2e|[^/]*\.\w*Tests?)\/|\.(test|spec)\.[jt]sx?$|Tests?\.cs$/;

export function isTestCaller(caller: Pick<BlastCaller, "file">): boolean {
  return TEST_FILE.test(caller.file);
}
