import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ConfigError } from '../../platform/errors.js';

const BUNDLE_URL = new URL('../../../../agent-runner/dist/index.js', import.meta.url);

/** Reads the built runner. Injectable into CiExportService so tests never depend on `dist/`. */
export async function readRunnerBundle(): Promise<string> {
  try {
    return await readFile(fileURLToPath(BUNDLE_URL), 'utf8');
  } catch {
    throw new ConfigError('Runner bundle missing: run "pnpm build" in agent-runner');
  }
}
