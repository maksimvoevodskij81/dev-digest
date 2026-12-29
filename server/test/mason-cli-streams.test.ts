import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';

// spawn is the I/O boundary: a fake child lets the test break its pipes on demand.
const children: EventEmitter[] = [];
vi.mock('node:child_process', () => ({
  spawn: () => {
    const child = Object.assign(new EventEmitter(), {
      pid: undefined,
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      stdin: Object.assign(new EventEmitter(), { end: () => {} }),
    });
    children.push(child);
    return child;
  },
}));
vi.mock('node:fs/promises', async (orig) => ({
  ...(await orig<typeof import('node:fs/promises')>()),
  access: async () => undefined,
  stat: async () => ({ isFile: () => true, isDirectory: () => true }),
}));

const { ProcessMasonCli } = await import('../src/adapters/mason/index.js');

describe('ProcessMasonCli stream errors', () => {
  afterEach(() => {
    children.length = 0;
  });

  it.each(['stdout', 'stderr'] as const)('a %s stream error settles with MASON_CLI_ERROR', async (name) => {
    const cli = new ProcessMasonCli({ cliPath: '/x/fe', baseEnv: { FLOW_HOME: '/h' } });
    const read = cli.read({ cmd: 'status' }).catch((e: { code: string }) => e);
    for (let i = 0; i < 20 && children.length === 0; i++) await new Promise((r) => setTimeout(r, 5));
    (children[0] as unknown as Record<string, EventEmitter>)[name]!.emit('error', new Error('EPIPE'));
    // the read fails fast with a CLI error instead of hanging until the timeout
    expect(await read).toMatchObject({ code: 'MASON_CLI_ERROR' });
  });
});
