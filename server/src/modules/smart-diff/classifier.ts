import type { SmartDiffRole } from '@devdigest/shared';
import { CLASSIFY_RULES } from './constants.js';

/** Pure: maps a repo-relative file path to its Smart Diff role. First matching rule wins, else `core`. */
export function classifyFile(path: string): SmartDiffRole {
  const normalized = path.replace(/\\/g, '/').replace(/^\.\//, '');
  for (const rule of CLASSIFY_RULES) {
    if (rule.patterns.some((re) => re.test(normalized))) return rule.role;
  }
  return 'core';
}
