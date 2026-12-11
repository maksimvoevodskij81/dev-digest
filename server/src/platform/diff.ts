/**
 * Pure unified-diff parser, re-exported so feature modules never import from `src/adapters/*`
 * (onion rule). The implementation stays in the git adapter folder.
 */
export { parseUnifiedDiff } from '../adapters/git/diff-parser.js';
