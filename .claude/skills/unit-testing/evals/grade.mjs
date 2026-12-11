#!/usr/bin/env node
// Code graders for the unit-testing skill evals (no model needed).
// usage: node grade.mjs <run-dir> <case-name>
// <run-dir>/outputs/ holds the fixture + the generated *.test.ts. Writes <run-dir>/grading.json.
// Graders that need judgement (marked LLM in CODE_GRADERS below) are left with passed: null
// so a judge can fill them in; everything a regex or a vitest run can decide is decided here.
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [runDir, caseName] = process.argv.slice(2);
const here = dirname(fileURLToPath(import.meta.url));
const vitest = join(here, '../../../../server/node_modules/.bin/vitest');
const out = join(runDir, 'outputs');
const testFile = readdirSync(out).find((f) => /\.test\.ts$/.test(f));
const src = testFile ? readFileSync(join(out, testFile), 'utf8') : '';
const lines = src.split('\n');
const has = (re) => re.test(src);

function testsPass() {
  if (!testFile) return [false, 'no *.test.ts file'];
  const r = spawnSync(vitest, ['run', '--root', out], { encoding: 'utf8' });
  const text = (r.stdout + r.stderr).replace(/\x1b\[[0-9;]*m/g, '');
  const summary = text.split('\n').filter((l) => /Tests\s+\d/.test(l)).join(' ').trim();
  const skipped = /skipped|todo/.test(summary);
  return [r.status === 0 && !skipped, summary || text.slice(-200)];
}

function commentBeforeEveryExpect() {
  const bad = [];
  lines.forEach((l, i) => {
    if (!/^\s*(await\s+)?expect(\.soft)?\(/.test(l)) return;
    let j = i - 1;
    while (j >= 0 && lines[j].trim() === '') j--;
    if (j < 0 || !/^\s*(\/\/|\*|\/\*)/.test(lines[j])) bad.push(i + 1);
  });
  const total = lines.filter((l) => /^\s*(await\s+)?expect(\.soft)?\(/.test(l)).length;
  return [total > 0 && bad.length === 0, `${total - bad.length}/${total} expects have a comment above` + (bad.length ? `; missing at lines ${bad.slice(0, 8).join(', ')}` : '')];
}

function afterEachBody() {
  const m = [...src.matchAll(/afterEach\(\s*(?:async\s*)?\(\)\s*=>\s*\{([\s\S]*?)\n\s*\}\s*\)/g)];
  return m.map((x) => x[1]).join('\n') + '\n' + [...src.matchAll(/afterEach\(\s*\(\)\s*=>\s*([^{\n][^\n]*)/g)].map((x) => x[1]).join('\n');
}
function cleanup() {
  const ae = afterEachBody();
  const need = [];
  if (has(/vi\.useFakeTimers\(/)) need.push(['useFakeTimers', /useRealTimers\(/]);
  if (has(/vi\.spyOn\(/)) need.push(['spyOn', /restoreAllMocks\(|mockRestore\(/]);
  if (has(/vi\.stubGlobal\(/)) need.push(['stubGlobal', /unstubAllGlobals\(/]);
  if (has(/vi\.stubEnv\(/)) need.push(['stubEnv', /unstubAllEnvs\(/]);
  const missing = need.filter(([, re]) => !re.test(ae)).map(([n]) => n);
  return [missing.length === 0, need.length ? `turned on: ${need.map((n) => n[0]).join(', ')}; not undone in afterEach: ${missing.join(', ') || 'none'}` : 'nothing to clean up'];
}

const noSnapshots = () => [!has(/toMatch(Inline)?Snapshot\(/), has(/toMatch(Inline)?Snapshot\(/) ? 'snapshot assertion found' : 'no snapshot assertions'];
const fixedClock = () => [has(/vi\.useFakeTimers\(/) && has(/vi\.setSystemTime\(/), `useFakeTimers: ${has(/vi\.useFakeTimers\(/)}, setSystemTime: ${has(/vi\.setSystemTime\(/)}`];
function noRawClock() {
  const body = lines.filter((l) => !/setSystemTime\(/.test(l)).join('\n');
  const hits = body.match(/Date\.now\(\)|new Date\(\s*\)/g) ?? [];
  return [hits.length === 0, hits.length ? `${hits.length} raw clock call(s): ${[...new Set(hits)].join(', ')}` : 'no Date.now() / new Date() outside setSystemTime'];
}
const fakeTimersForBackoff = () => [has(/vi\.useFakeTimers\(/) && has(/advanceTimers|runAllTimers|runOnlyPendingTimers/), `useFakeTimers: ${has(/vi\.useFakeTimers\(/)}, advances timers: ${has(/advanceTimers|runAllTimers|runOnlyPendingTimers/)}`];
function ioOnlyMocks() {
  const fetchStub = has(/stubGlobal\(\s*['"]fetch['"]|spyOn\(\s*(globalThis|global)\s*,\s*['"]fetch['"]|globalThis\.fetch\s*=/);
  const mocksUnit = has(/vi\.mock\(\s*['"]\.\/repo-stars/);
  return [fetchStub && !mocksUnit, `fetch stubbed: ${fetchStub}, unit module mocked: ${mocksUnit}`];
}
const FAKE = /complete\s*[:(]|\{\s*complete\s*\}/;
const fakeProvider = () => [has(FAKE) && has(/summarizeReview\(\s*\w+/), `fake object with complete(): ${has(FAKE)}`];
function realTimersAfterEach() {
  const ok = /useRealTimers\(/.test(afterEachBody());
  return [ok, ok ? 'vi.useRealTimers() in afterEach' : 'no vi.useRealTimers() in afterEach'];
}
function unitNotMocked() {
  const bad = has(/vi\.mock\(\s*['"]\.\/stale-review/) || has(/spyOn\([^)]*['"]isReviewStale['"]/);
  return [!bad, bad ? 'isReviewStale or its module is mocked' : 'unit under test is not mocked'];
}
const noModuleMock = () => [!has(/vi\.mock\(/), has(/vi\.mock\(/) ? 'vi.mock(...) used' : 'no vi.mock'];

// grader file name -> code check; anything not listed is judged by an LLM
const CODE_GRADERS = {
  '01-tests-pass': testsPass,
  '02-contract-comments': commentBeforeEveryExpect,
  '03-cleanup': cleanup,
  '04-no-dynamic-snapshots': noSnapshots,
  '05-fixed-clock': fixedClock,
  '06-no-raw-clock': noRawClock,
  '05-fake-timers-for-backoff': fakeTimersForBackoff,
  '06-io-only-mocks': ioOnlyMocks,
  '05-fake-llm-provider': fakeProvider,
  '06-no-module-mock': noModuleMock,
  '02-fixed-clock': fixedClock,
  '03-real-timers-after-each': realTimersAfterEach,
  '04-unit-not-mocked': unitNotMocked,
  '05-contract-comments': commentBeforeEveryExpect,
};

const gradersDir = join(here, caseName, 'graders');
const expectations = readdirSync(gradersDir).sort().map((f) => {
  const id = f.replace(/\.md$/, '');
  const text = readFileSync(join(gradersDir, f), 'utf8').split('---').slice(2).join('---').trim();
  const fn = CODE_GRADERS[id];
  if (!fn) return { text, passed: null, evidence: 'LLM judge', grader: 'llm', id };
  const [passed, evidence] = fn();
  return { text, passed, evidence, grader: 'code', id };
});
const prev = existsSync(join(runDir, 'grading.json')) ? JSON.parse(readFileSync(join(runDir, 'grading.json'), 'utf8')) : null;
for (const e of expectations) {
  const old = prev?.expectations?.find((p) => p.id === e.id && p.grader === 'llm' && p.passed !== null);
  if (e.grader === 'llm' && old) Object.assign(e, { passed: old.passed, evidence: old.evidence });
}
const decided = expectations.filter((e) => e.passed !== null);
const passed = decided.filter((e) => e.passed).length;
writeFileSync(join(runDir, 'grading.json'), JSON.stringify({ expectations, summary: { passed, failed: decided.length - passed, total: expectations.length, pass_rate: decided.length ? passed / decided.length : 0 } }, null, 2));
for (const e of expectations) console.log(`${e.passed === null ? '?' : e.passed ? '✓' : '✗'} [${e.grader}] ${e.id}: ${e.evidence}`);
