import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { buildFiles, zipFiles } from '../src/modules/ci/bundle.js';
import { agentManifestPath, workflowPath } from '../src/modules/ci/constants.js';
import { ValidationError } from '../src/platform/errors.js';

const input = {
  manifestPath: agentManifestPath('rev'),
  manifestYaml: 'name: Rev\n',
  skills: [
    { name: 'Style Guide', content: '# style' },
    { name: 'SQL', content: '# sql' },
  ],
  memory: '',
  workflowPath: workflowPath('rev'),
  workflowText: 'name: x\n',
  runnerJs: 'console.log("é")',
};

describe('buildFiles', () => {
  it('lists manifest, one md per skill, memory, workflow, runner package and runner', () => {
    // expected: AC-6 file list in order; only the workflow is editable (AC-7)
    const files = buildFiles(input);
    expect(files.map((f) => f.path)).toEqual([
      '.devdigest/agents/rev.yaml',
      '.devdigest/skills/style-guide.md',
      '.devdigest/skills/sql.md',
      '.devdigest/memory.jsonl',
      '.github/workflows/devdigest-rev.yml',
      '.devdigest/runner/package.json',
      '.devdigest/runner/index.js',
    ]);
    expect(files.filter((f) => f.editable).map((f) => f.path)).toEqual(['.github/workflows/devdigest-rev.yml']);
    expect(files.find((f) => f.path.endsWith('memory.jsonl'))!.contents).toBe('');
    expect(JSON.parse(files.find((f) => f.path.endsWith('runner/package.json'))!.contents)).toEqual({ type: 'module' });
  });

  it('keeps skill file names inside .devdigest/skills (no traversal)', () => {
    // expected: hostile names become safe slugs; unusable ones are rejected
    const files = buildFiles({ ...input, skills: [{ name: '../../.github/workflows/x', content: 'c' }] });
    expect(files[1]!.path).toBe('.devdigest/skills/github-workflows-x.md');
    expect(() => buildFiles({ ...input, skills: [{ name: '../..', content: 'c' }] })).toThrow(ValidationError);
  });
});

describe('zipFiles', () => {
  it('contains the same paths and bytes as the file list', () => {
    // expected: AC-15, including UTF-8 content
    const files = buildFiles(input);
    const zip = unzipSync(zipFiles(files));
    expect(Object.keys(zip).sort()).toEqual(files.map((f) => f.path).sort());
    for (const f of files) expect(strFromU8(zip[f.path]!)).toBe(f.contents);
  });
});
