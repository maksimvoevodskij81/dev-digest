import { zipSync, strToU8 } from 'fflate';
import type { CiFile } from '@devdigest/shared';
import { MEMORY_PATH, RUNNER_PACKAGE_JSON, RUNNER_PACKAGE_PATH, RUNNER_PATH, skillPath } from './constants.js';
import { skillSlugs } from './manifest.js';

export interface BuildFilesInput {
  /** Repo-relative path of the agent manifest, e.g. `.devdigest/agents/<slug>.yaml`. */
  manifestPath: string;
  manifestYaml: string;
  skills: { name: string; content: string }[];
  /** `memory.jsonl` contents (empty string today). */
  memory: string;
  workflowPath: string;
  workflowText: string;
  runnerJs: string;
}

/** Only the workflow is editable in the wizard (AC-7). */
export function buildFiles(i: BuildFilesInput): CiFile[] {
  const slugs = skillSlugs(i.skills.map((s) => s.name));
  return [
    { path: i.manifestPath, contents: i.manifestYaml, editable: false },
    ...i.skills.map((s, n) => ({ path: skillPath(slugs[n]!), contents: s.content, editable: false })),
    { path: MEMORY_PATH, contents: i.memory, editable: false },
    { path: i.workflowPath, contents: i.workflowText, editable: true },
    { path: RUNNER_PACKAGE_PATH, contents: RUNNER_PACKAGE_JSON, editable: false },
    { path: RUNNER_PATH, contents: i.runnerJs, editable: false },
  ];
}

export function zipFiles(files: CiFile[]): Uint8Array {
  return zipSync(Object.fromEntries(files.map((f) => [f.path, strToU8(f.contents)])));
}
