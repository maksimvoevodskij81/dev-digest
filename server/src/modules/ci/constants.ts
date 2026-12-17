/** Export-to-CI constants. Pure: no I/O. */

export const CI_BRANCH = 'devdigest/ci';

export const DEVDIGEST_DIR = '.devdigest';
export const RUNNER_PATH = '.devdigest/runner/index.js';
/** The bundle is ESM; this makes `node` treat it so even in a `"type": "commonjs"` target repo. */
export const RUNNER_PACKAGE_PATH = '.devdigest/runner/package.json';
export const RUNNER_PACKAGE_JSON = '{"type":"module"}\n';
export const MEMORY_PATH = '.devdigest/memory.jsonl';
export const WORKFLOW_DIR = '.github/workflows';

export const agentManifestPath = (slug: string): string => `${DEVDIGEST_DIR}/agents/${slug}.yaml`;
export const skillPath = (slug: string): string => `${DEVDIGEST_DIR}/skills/${slug}.md`;
export const workflowPath = (slug: string): string => `${WORKFLOW_DIR}/devdigest-${slug}.yml`;
export const checkName = (slug: string): string => `devdigest-review-${slug}`;

export interface ActionPin {
  /** Full 40-hex commit SHA. */
  sha: string;
  /** Release tag the SHA belongs to (written as a `# vX.Y.Z` comment). */
  version: string;
}

export const ACTION_PINS = {
  checkout: { sha: '3d3c42e5aac5ba805825da76410c181273ba90b1', version: 'v7.0.1' },
  setupNode: { sha: '8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce', version: 'v7.2.0' },
  uploadArtifact: { sha: 'cf430e030ddbb5b0abf93d22962f4752f3646cd9', version: 'v7.0.2' },
} as const satisfies Record<string, ActionPin>;

export type ActionPins = Record<keyof typeof ACTION_PINS, ActionPin>;

export const ARTIFACT_NAME = 'devdigest-result';
export const RESULT_FILE = 'devdigest-result.json';
export const MAX_ARTIFACT_BYTES = 256 * 1024;
export const DEFAULT_TIMEOUT_MIN = 10;
export const GENERATED_TARGETS = ['gha'] as const;
