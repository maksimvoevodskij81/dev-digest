import { CiTrigger, CiPostAs } from '@devdigest/shared/contracts/ci-export.js';
import {
  ACTION_PINS,
  ARTIFACT_NAME,
  DEFAULT_TIMEOUT_MIN,
  RESULT_FILE,
  RUNNER_PATH,
  checkName,
  type ActionPins,
} from './constants.js';
import { slugify } from './manifest.js';

export interface WorkflowOptions {
  slug: string;
  agentName: string;
  triggers: CiTrigger[];
  postAs: CiPostAs;
  pins?: ActionPins;
  timeoutMin?: number;
}

/**
 * The agent name is user text. Emit it as a YAML double-quoted scalar (JSON string syntax is valid YAML):
 * control chars and newlines collapse to a space, and braces are dropped so no `${{ ... }}` can survive.
 */
function safeName(name: string): string {
  const clean = name
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/[{}]/g, '')
    .trim();
  return JSON.stringify(`DevDigest: ${clean}`);
}

export function renderWorkflow(opts: WorkflowOptions): string {
  const slug = slugify(opts.slug, 'name'); // re-validate: it lands in group, job id and env
  const triggers = CiTrigger.array().min(1).parse(opts.triggers);
  const postAs = CiPostAs.parse(opts.postAs);
  const pins = opts.pins ?? ACTION_PINS;
  const timeout = Math.min(Math.max(Math.trunc(opts.timeoutMin ?? DEFAULT_TIMEOUT_MIN), 1), 15);
  const perms = postAs === 'none' ? ['contents: read'] : ['contents: read', 'pull-requests: write'];
  const uses = (n: string, p: { sha: string; version: string }) => `${n}@${p.sha} # ${p.version}`;

  return [
    `name: ${safeName(opts.agentName)}`,
    '',
    'on:',
    '  pull_request:',
    `    types: [${triggers.join(', ')}]`,
    '',
    'permissions:',
    ...perms.map((p) => `  ${p}`),
    '',
    'concurrency:',
    `  group: devdigest-${slug}-\${{ github.event.pull_request.number }}`,
    '  cancel-in-progress: true',
    '',
    'jobs:',
    `  ${checkName(slug)}:`,
    '    # Fork PRs get no secrets, so they are skipped.',
    "    if: github.event.pull_request.head.repo.full_name == github.repository",
    '    runs-on: ubuntu-latest',
    `    timeout-minutes: ${timeout}`,
    '    steps:',
    '      # Runner and manifest come from the base commit, so a PR cannot change what receives the secret.',
    `      - uses: ${uses('actions/checkout', pins.checkout)}`,
    '        with:',
    '          ref: ${{ github.event.pull_request.base.sha }}',
    '          persist-credentials: false',
    `      - uses: ${uses('actions/setup-node', pins.setupNode)}`,
    '        with:',
    '          node-version: 20',
    '      # placeholder: uses: devdigest/review-action@v1 (not published)',
    '      - name: Run DevDigest review',
    `        if: \${{ hashFiles('${RUNNER_PATH}') != '' }}`,
    `        run: node ${RUNNER_PATH}`,
    '        env:',
    '          OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}',
    '          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}',
    '          PR_NUMBER: ${{ github.event.pull_request.number }}',
    '          PR_HEAD_SHA: ${{ github.event.pull_request.head.sha }}',
    '          DEVDIGEST_RUN_URL: ${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}',
    `          DEVDIGEST_POST_AS: ${postAs}`,
    `          DEVDIGEST_AGENT: ${slug}`,
    `      - uses: ${uses('actions/upload-artifact', pins.uploadArtifact)}`,
    '        if: ${{ !cancelled() }}',
    '        with:',
    `          name: ${ARTIFACT_NAME}`,
    `          path: ${RESULT_FILE}`,
    '          if-no-files-found: ignore',
    '          retention-days: 7',
    '',
  ].join('\n');
}
