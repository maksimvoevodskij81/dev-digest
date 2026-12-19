import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// AC-16 / EC-14: every LLM and GitHub call goes through the container, which holds the guard.
const MODULES = join(__dirname, '..', 'src', 'modules');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
  });
}

const files = walk(MODULES).map((p) => ({ rel: relative(MODULES, p).split('\\').join('/'), src: readFileSync(p, 'utf8') }));
const using = (re: RegExp) => files.filter((f) => re.test(f.src)).map((f) => f.rel).sort();

describe('work profile choke point (static)', () => {
  it('no module imports an LLM or GitHub adapter directly', () => {
    // expected: providers and clients only come from the container
    const bad = using(/from\s+['"][^'"]*adapters\/(llm|github)\//);
    expect(bad).toEqual([]);
    expect(using(/\bOpenRouterProvider\b/)).toEqual([]);
  });

  it('NO_REPO_DATA is used only where no repo data is sent', () => {
    // expected: model listing and test-connection only; eval always passes a routing ctx (AC-27)
    expect(using(/\bNO_REPO_DATA\b/)).toEqual([
      'agents/service.ts',
      'settings/routes.ts',
    ]);
  });

  it('githubForClass is used only by Settings test-connection', () => {
    // expected: the token class is chosen by repo owner everywhere else
    expect(using(/\bgithubForClass\b/)).toEqual(['settings/routes.ts']);
  });
});
