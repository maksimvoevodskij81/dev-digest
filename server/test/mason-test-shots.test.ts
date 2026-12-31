import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProcessMasonCli } from '../src/adapters/mason/index.js';
import { MockAuthProvider, MockMasonCli } from '../src/adapters/mocks.js';
import { buildApp } from '../src/app.js';
import type { Db } from '../src/db/client.js';
import { loadConfig } from '../src/platform/config.js';
import { NotFoundError } from '../src/platform/errors.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

describe.skipIf(process.platform === 'win32')('ProcessMasonCli.readTestShot', () => {
  let root: string;
  let home: string;
  let shots: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'mason-shots-'));
    home = join(root, 'flow');
    shots = join(home, 'tickets', 'ABC-1', 'build', 'c1', 'test-shots');
    mkdirSync(shots, { recursive: true });
    writeFileSync(join(shots, 'case-1.png'), PNG);
    writeFileSync(join(root, 'case-1.png'), PNG);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  // a CLI path that does not exist: a read must not need or start the CLI
  const read = (key = 'ABC-1', child = 'c1', file = 'case-1.png') =>
    new ProcessMasonCli({ cliPath: '/nonexistent/flow-engine', baseEnv: { FLOW_HOME: home } }).readTestShot(key, child, file);

  it('returns the bytes of a good file', async () => {
    // the file comes back unchanged
    expect(await read()).toEqual(PNG);
  });

  it.each([
    ['a bad key', 'abc-1', 'c1', 'case-1.png'],
    ['a bad child', 'ABC-1', '..', 'case-1.png'],
    ['a bad file name', 'ABC-1', 'c1', '../../../../../../case-1.png'],
    ['a missing file', 'ABC-1', 'c1', 'case-2.png'],
  ])('refuses %s', async (_name, key, child, file) => {
    // one 404 for every reason, and no path in the message
    await expect(read(key, child, file)).rejects.toThrow(new NotFoundError('Screenshot not found'));
  });

  it.each([
    ['a symlink that points outside', () => symlinkSync(join(root, 'case-1.png'), join(shots, 'case-2.png'))],
    ['a file that is no PNG', () => writeFileSync(join(shots, 'case-2.png'), 'secret text')],
    ['a folder', () => mkdirSync(join(shots, 'case-2.png'))],
    ['a file over 10 MB', () => {
      writeFileSync(join(shots, 'case-2.png'), PNG);
      truncateSync(join(shots, 'case-2.png'), 10 * 1024 * 1024 + 1);
    }],
  ])('refuses %s', async (_name, make) => {
    make();
    // refused like a missing file
    await expect(read('ABC-1', 'c1', 'case-2.png')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuses a test-shots folder that is a symlink pointing outside', async () => {
    rmSync(shots, { recursive: true });
    symlinkSync(root, shots);
    // the folder leads out of FLOW_HOME, although it holds a good PNG of that name
    await expect(read()).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('GET /mason/tickets/:key/test-shots/:child/:file (no DB)', () => {
  const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
  const get = async (file: string) => {
    const masonCli = new MockMasonCli({ shots: { 'ABC-1/c1/case-1.png': PNG } });
    const app = await buildApp({ config, db: {} as Db, overrides: { masonCli, auth: new MockAuthProvider() } });
    try {
      return await app.inject({ method: 'GET', url: `/mason/tickets/ABC-1/test-shots/c1/${file}` });
    } finally {
      await app.close();
    }
  };

  it('serves the PNG with headers the web page on another port can use', async () => {
    const res = await get('case-1.png?at=2026-12-30T10%3A00%3A00Z');
    // the picture itself
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload).toEqual(PNG);
    // typed, never cached, readable from the same site
    expect(res.headers).toMatchObject({
      'content-type': 'image/png',
      'cache-control': 'no-store',
      'cross-origin-resource-policy': 'same-site',
    });
  });

  it('422 for a bad file name, 404 for a missing file', async () => {
    // refused by the schema
    expect((await get('notes.txt')).statusCode).toBe(422);
    // a good name with no file
    expect((await get('case-2.png')).statusCode).toBe(404);
  });
});
