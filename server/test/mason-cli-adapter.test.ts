import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ProcessMasonCli, killAllMasonChildren } from '../src/adapters/mason/index.js';
import { DEFAULT_CLI_PATH } from '../src/adapters/mason/constants.js';
import { MockMasonCli } from '../src/adapters/mocks.js';
import { loadConfig } from '../src/platform/config.js';
import { MasonCliError } from '../src/platform/mason-errors.js';
import { NotFoundError, ValidationError } from '../src/platform/errors.js';
import { FakeCliDir } from './helpers/mason-fake-cli.js';

const posix = process.platform !== 'win32';

/** Run `fn`, return the thrown value (fails if nothing is thrown). */
async function thrown(fn: () => Promise<unknown>): Promise<any> {
  try {
    await fn();
  } catch (e) {
    return e;
  }
  throw new Error('expected a throw');
}

const lines = (file: string): string[] =>
  existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];

describe.skipIf(!posix)('ProcessMasonCli', () => {
  let fake: FakeCliDir;
  beforeEach(() => {
    fake = new FakeCliDir();
  });
  afterEach(() => fake.cleanup());

  const make = (cli: string, extra: Record<string, unknown> = {}, env: NodeJS.ProcessEnv = {}) =>
    new ProcessMasonCli({
      cliPath: cli,
      baseEnv: { PATH: process.env.PATH, FLOW_HOME: fake.home, ...env },
      ...extra,
    });

  describe('argv', () => {
    it('runs from a path with spaces and ; as one argv entry', async () => {
      mkdirSync(join(fake.root, 'a b;c'));
      const argsFile = join(fake.root, 'args');
      const cli = fake.script(
        join('a b;c', 'flow-engine'),
        `for a in "$@"; do echo "$a" >> '${argsFile}'; done\necho '{"ok":true}'`,
      );
      const res = await make(cli).read({ cmd: 'status' });
      // The command ran and nothing after the ';' was executed as a shell command.
      expect(res).toEqual({ ok: true });
      expect(lines(argsFile)).toEqual(['status', '--json']);
    });

    it('builds the exact argv for status, inbox and explain', async () => {
      const { cli, argsFile } = fake.logging('fe');
      const adapter = make(cli);
      await adapter.read({ cmd: 'status' });
      await adapter.read({ cmd: 'inbox' });
      await adapter.read({ cmd: 'explain', key: 'ABC-1' });
      // Each call is only the read verb plus --json (never --dry-run, never a write verb).
      expect(lines(argsFile)).toEqual([
        'status', '--json', 'inbox', '--json', 'explain', 'ABC-1', '--json',
      ]);
    });

    it('cannot run approve (runtime guard on a cast)', async () => {
      const { cli, argsFile } = fake.logging('fe');
      const err = await thrown(() => make(cli).read({ cmd: 'approve', key: 'ABC-1' } as never));
      // An unknown verb is refused with 422 and the CLI is never started.
      expect(err).toBeInstanceOf(ValidationError);
      expect(lines(argsFile)).toEqual([]);
    });

    it('refuses a bad key with 422 before spawning', async () => {
      const { cli, argsFile } = fake.logging('fe');
      const err = await thrown(() => make(cli).read({ cmd: 'explain', key: 'ABC-1; rm -rf' }));
      // Key regex fails: validation error and the fake CLI log stays empty.
      expect(err).toBeInstanceOf(ValidationError);
      expect(err.statusCode).toBe(422);
      expect(lines(argsFile)).toEqual([]);
    });
  });

  describe('environment', () => {
    it('passes only the allowlist plus FLOW_HOME', async () => {
      const envFile = join(fake.root, 'env');
      const cli = fake.script('fe', `env > '${envFile}'\necho '{}'`);
      const allowed = {
        PATH: process.env.PATH,
        HOME: '/home/u',
        LANG: 'C',
        LC_ALL: 'C',
        REPOS_ROOT: '/repos',
        FLOW_FOO: 'bar',
        FLOW_HOME: fake.home,
      };
      const adapter = new ProcessMasonCli({
        cliPath: cli,
        baseEnv: {
          ...allowed,
          ANTHROPIC_API_KEY: 'fake',
          GITHUB_TOKEN: 'fake',
          DATABASE_URL: 'x',
          FLOW_DRY_RUN: '1',
        },
      });
      await adapter.read({ cmd: 'status' });
      const seen: Record<string, string> = {};
      for (const l of lines(envFile)) {
        const i = l.indexOf('=');
        seen[l.slice(0, i)] = l.slice(i + 1);
      }
      for (const shellAdded of ['PWD', 'OLDPWD', 'SHLVL', '_']) delete seen[shellAdded];
      // The four forbidden names never reach the CLI.
      for (const bad of ['ANTHROPIC_API_KEY', 'GITHUB_TOKEN', 'DATABASE_URL', 'FLOW_DRY_RUN']) {
        expect(seen).not.toHaveProperty(bad);
      }
      // What the CLI sees is exactly the allowlisted subset plus FLOW_HOME.
      expect(seen).toEqual(allowed);
    });

    it('defaults FLOW_HOME when the base env has none', async () => {
      const envFile = join(fake.root, 'env');
      const cli = fake.script('fe', `echo "$FLOW_HOME" > '${envFile}'\necho '{}'`);
      const adapter = new ProcessMasonCli({ cliPath: cli, baseEnv: { PATH: process.env.PATH } });
      // The default home may not exist on this machine: both outcomes are valid, never a crash.
      const err = await thrown(async () => {
        await adapter.read({ cmd: 'status' });
        throw new Error('ok');
      });
      if (err instanceof MasonCliError) expect(err.code).toBe('MASON_HOME_MISSING');
      else expect(lines(envFile)[0]).toBe(join(homedir(), 'flow'));
    });
  });

  describe('config', () => {
    it('reads FLOW_ENGINE once; empty or unset means the default path', () => {
      // Env value is carried into the config as is.
      expect(loadConfig({ FLOW_ENGINE: '/x/y' }).masonCliPath).toBe('/x/y');
      // An empty value counts as unset.
      expect(loadConfig({ FLOW_ENGINE: '' }).masonCliPath ?? DEFAULT_CLI_PATH).toBe(DEFAULT_CLI_PATH);
      expect(loadConfig({}).masonCliPath ?? DEFAULT_CLI_PATH).toBe(DEFAULT_CLI_PATH);
    });
  });

  describe('install and home checks', () => {
    it('missing file, non-executable file and directory -> MASON_NOT_INSTALLED', async () => {
      const dir = join(fake.root, 'adir');
      mkdirSync(dir, { mode: 0o755 });
      const plain = fake.script('plain', 'echo {}', 0o644);
      for (const p of [join(fake.root, 'nope'), plain, dir]) {
        const err = await thrown(() => make(p).read({ cmd: 'status' }));
        // Each is refused with the install code and the path in details.
        expect(err).toBeInstanceOf(MasonCliError);
        expect(err.code).toBe('MASON_NOT_INSTALLED');
        expect(err.details.cliPath).toBe(p);
      }
    });

    it('missing home -> MASON_HOME_MISSING', async () => {
      const { cli } = fake.logging('fe');
      const adapter = new ProcessMasonCli({
        cliPath: cli,
        baseEnv: { PATH: process.env.PATH, FLOW_HOME: join(fake.root, 'no-home') },
      });
      const err = await thrown(() => adapter.read({ cmd: 'status' }));
      // The home folder does not exist: dedicated code.
      expect(err.code).toBe('MASON_HOME_MISSING');
    });
  });

  describe('exit codes', () => {
    it('finds "no such ticket:" on its own line after a warning line', async () => {
      const cli = fake.script('fe', 'echo "warn: stale cache" >&2\necho "no such ticket: ABC-9" >&2\nexit 2');
      const err = await thrown(() => make(cli).read({ cmd: 'explain', key: 'ABC-9' }));
      // A warning before the message must not turn the 404 into a 502.
      expect(err).toBeInstanceOf(NotFoundError);
    });

    it('does not treat "no such ticket:" in the middle of a line as a 404', async () => {
      const cli = fake.script('fe', 'echo "oops no such ticket: ABC-9" >&2\nexit 2');
      const err = await thrown(() => make(cli).read({ cmd: 'explain', key: 'ABC-9' }));
      // Only a line that starts with the message counts.
      expect(err.code).toBe('MASON_CLI_ERROR');
    });

    it('exit 2 + "no such ticket:" -> 404', async () => {
      const cli = fake.script('fe', 'echo "no such ticket: ABC-9" >&2\nexit 2');
      const err = await thrown(() => make(cli).read({ cmd: 'explain', key: 'ABC-9' }));
      // The CLI says the ticket is unknown: NotFoundError (404).
      expect(err).toBeInstanceOf(NotFoundError);
      expect(err.statusCode).toBe(404);
    });

    it('exit 2 with other text -> MASON_CLI_ERROR, home shown as ~', async () => {
      const cli = fake.script('fe', `echo "bad record at ${homedir()}/flow/x.json" >&2\nexit 2`);
      const err = await thrown(() => make(cli).read({ cmd: 'explain', key: 'ABC-9' }));
      // Not the "no such ticket" text: generic CLI error; absolute home path is masked.
      expect(err.code).toBe('MASON_CLI_ERROR');
      expect(err.details.exitCode).toBe(2);
      expect(err.message).toContain('~/flow/x.json');
      expect(err.message).not.toContain(homedir());
    });

    describe('board', () => {
      const board = { cmd: 'board', key: 'ABC-100' } as const;

      it('builds the exact argv and refuses a bad key before spawning', async () => {
        const { cli, argsFile } = fake.logging('fe');
        await make(cli).read(board);
        expect(lines(argsFile)).toEqual(['board', 'ABC-100', '--json']);
        const err = await thrown(() => make(cli).read({ cmd: 'board', key: '--all' }));
        expect(err).toBeInstanceOf(ValidationError);
        expect(lines(argsFile)).toHaveLength(3);
      });

      it('exit 2 "no such Epic:" -> 404', async () => {
        const cli = fake.script('fe', 'echo "no such Epic: ABC-9" >&2\nexit 2');
        expect(await thrown(() => make(cli).read(board))).toBeInstanceOf(NotFoundError);
      });

      it('an old engine (general usage line) -> MASON_UNSUPPORTED_SCHEMA', async () => {
        const cli = fake.script('fe', 'echo "usage: flow-engine [--dry-run] status | inbox" >&2\nexit 2');
        expect((await thrown(() => make(cli).read(board))).code).toBe('MASON_UNSUPPORTED_SCHEMA');
      });

      it('exit 3, bad JSON and other exit 2 keep their own errors', async () => {
        const busy = fake.script('busy', 'exit 3');
        expect((await thrown(() => make(busy).read(board))).code).toBe('MASON_BUSY');
        const junk = fake.script('junk', 'echo nope');
        expect((await thrown(() => make(junk).read(board))).code).toBe('MASON_BAD_OUTPUT');
        const other = fake.script('other', 'echo "bad state" >&2\nexit 2');
        expect((await thrown(() => make(other).read(board))).code).toBe('MASON_CLI_ERROR');
      });

      it('a timeout gives MASON_TIMEOUT', async () => {
        const slow = fake.script('slow', 'sleep 5');
        expect((await thrown(() => make(slow, { timeoutMs: 100 }).read(board))).code).toBe('MASON_TIMEOUT');
      });
    });

    it('exit 3 -> MASON_BUSY (409)', async () => {
      const cli = fake.script('fe', 'exit 3');
      const err = await thrown(() => make(cli).read({ cmd: 'status' }));
      // Exit 3 means the engine is busy.
      expect(err.code).toBe('MASON_BUSY');
      expect(err.statusCode).toBe(409);
    });

    it('keeps a fake token in stderr out of message and details', async () => {
      const token = 'ghp_' + 'a'.repeat(30);
      const cli = fake.script('fe', `echo "auth failed ${token}" >&2\nexit 1`);
      const err = await thrown(() => make(cli).read({ cmd: 'status' }));
      // The secret is redacted everywhere the browser could see it.
      expect(JSON.stringify({ m: err.message, d: err.details })).not.toContain(token);
    });
  });

  describe('output', () => {
    it('garbage stdout -> MASON_BAD_OUTPUT with a short excerpt and the update hint', async () => {
      const cli = fake.script('fe', `head -c 2000 /dev/zero | tr '\\0' 'x'`);
      const err = await thrown(() => make(cli).read({ cmd: 'status' }));
      // Not JSON: bad output, excerpt capped at 300, hint present.
      expect(err.code).toBe('MASON_BAD_OUTPUT');
      expect(err.details.excerpt.length).toBeLessThanOrEqual(300);
      expect(err.message).toContain('update flow-engine');
    });

    it('5 MiB stdout -> MASON_BAD_OUTPUT', async () => {
      const cli = fake.script('fe', `head -c 5242880 /dev/zero | tr '\\0' 'a'`);
      const err = await thrown(() => make(cli).read({ cmd: 'status' }));
      // Over the 4 MiB cap: killed and refused.
      expect(err.code).toBe('MASON_BAD_OUTPUT');
    });
  });

  describe('timeout and concurrency', () => {
    it('timeout kills the whole process group', async () => {
      const pidFile = join(fake.root, 'pid');
      const cli = fake.script('fe', `sleep 30 &\necho $! > '${pidFile}'\nwait`);
      const err = await thrown(() => make(cli, { timeoutMs: 300 }).read({ cmd: 'status' }));
      // Timeout code, and the grandchild `sleep` is dead too.
      expect(err.code).toBe('MASON_TIMEOUT');
      const pid = Number(lines(pidFile)[0]);
      expect(pid).toBeGreaterThan(0);
      let alive = true;
      for (let i = 0; i < 20 && alive; i++) {
        try {
          process.kill(pid, 0);
          await new Promise((r) => setTimeout(r, 50));
        } catch {
          alive = false;
        }
      }
      expect(alive).toBe(false);
    });

    it('timeout clock starts at spawn, not while queued', async () => {
      const cli = fake.script('fe', `sleep 0.3\necho '{"ok":1}'`);
      const adapter = make(cli, { timeoutMs: 500 });
      const results = await Promise.all(
        [1, 2, 3].map(() => adapter.read({ cmd: 'status' })),
      );
      // The third read waits ~300 ms for a slot, then runs 300 ms (600 > the 500 ms timeout): it still succeeds.
      expect(results).toEqual([{ ok: 1 }, { ok: 1 }, { ok: 1 }]);
    });

    it('runs at most 2 reads at once', async () => {
      const log = join(fake.root, 'markers');
      const cli = fake.script('fe', `echo start >> '${log}'\nsleep 0.2\necho end >> '${log}'\necho '{}'`);
      const adapter = make(cli);
      await Promise.all([1, 2, 3, 4, 5].map(() => adapter.read({ cmd: 'status' })));
      let cur = 0;
      let max = 0;
      for (const m of lines(log)) {
        cur += m === 'start' ? 1 : -1;
        max = Math.max(max, cur);
      }
      // All 5 ran, never more than 2 at the same time.
      expect(lines(log).filter((m) => m === 'start')).toHaveLength(5);
      expect(max).toBeLessThanOrEqual(2);
    });


    it('a queued read that waits too long fails with MASON_BUSY and never spawns', async () => {
      const log = join(fake.root, 'spawns');
      const cli = fake.script('fe', `echo run >> '${log}'\nsleep 0.6\necho '{}'`);
      const adapter = make(cli, { maxConcurrent: 1, queueTimeoutMs: 150 });
      const first = adapter.read({ cmd: 'status' });
      for (let i = 0; i < 100 && lines(log).length === 0; i++) await new Promise((r) => setTimeout(r, 5)); // the first read holds the slot
      const second = thrown(() => adapter.read({ cmd: 'status' }));
      // The waiter gave up after 150 ms: busy error (409).
      expect((await second).code).toBe('MASON_BUSY');
      await first;
      // Give a wrongly kept waiter time to spawn; only the first read ever started the CLI.
      await new Promise((r) => setTimeout(r, 100));
      expect(lines(log)).toHaveLength(1);
      // The slot is free again for a later read.
      expect(await adapter.read({ cmd: 'status' })).toEqual({});
    });
  });

  describe('writes', () => {
    it('builds the exact argv for approve, reject and run', async () => {
      const { cli, argsFile } = fake.logging('fe', 'ABC-1: waiting');
      const adapter = make(cli);
      await adapter.decide('ABC-1-2', false);
      await adapter.decide('ABC-1-2', true);
      await adapter.decide('ABC-1-2', false, true);
      const run = await adapter.startRun('ABC-1');
      // The run ends by itself with its exit code and the end of its output.
      expect(await run.done).toEqual({ exitCode: 0, tail: 'ABC-1: waiting' });
      expect(lines(argsFile)).toEqual(['approve', 'ABC-1-2', 'approve', 'ABC-1-2', '--reject', 'approve', 'ABC-1-2', '--no-devdigest', 'run', 'ABC-1']);
    });

    it('close, reopen and restart: exact argv, refusal and busy engine', async () => {
      const { cli, argsFile } = fake.logging('fe', 'ok');
      for (const c of ['close', 'reopen', 'restart'] as const) await make(cli).ticketCommand(c, 'ABC-1');
      // the engine wants a reason for close; the page does not ask for one
      expect(lines(argsFile)).toEqual(['close', 'ABC-1', '--note', 'archived in DevDigest', 'reopen', 'ABC-1', 'restart', 'ABC-1']);
      expect(await thrown(() => make(cli).ticketCommand('close', '--help'))).toBeInstanceOf(ValidationError);
      const no = await thrown(() => make(fake.script('no', 'echo "restart refused: ABC-1 has code" >&2; exit 2')).ticketCommand('restart', 'ABC-1'));
      // the engine's words reach the page
      expect([no.code, no.message]).toEqual(['MASON_REFUSED', 'restart refused: ABC-1 has code']);
      expect((await thrown(() => make(fake.script('busy', 'exit 3')).ticketCommand('close', 'ABC-1'))).code).toBe('MASON_BUSY');
      expect((await thrown(() => make(cli, {}, { FLOW_DRY_RUN: '1' }).ticketCommand('close', 'ABC-1'))).code).toBe('MASON_WRITES_DISABLED');
    });

    it('translate: the text goes on stdin, a failure keeps its words, an old engine is named', async () => {
      const echo = make(fake.script('tr', 'read -r line; echo "{\\"ok\\":true,\\"text\\":\\"$1 $2 $line\\"}"'));
      // two arguments only: the text is not one of them
      expect(await echo.translate('Mason says')).toBe('translate --json Mason says');
      const no = await thrown(() => make(fake.script('no2', `echo '{"ok":false,"code":"TRANSLATE_FAILED","message":"limit reached"}'; exit 2`)).translate('x'));
      expect([no.code, no.message]).toEqual(['MASON_REFUSED', 'limit reached']);
      const old = await thrown(() => make(fake.script('old', 'echo "usage: flow-engine [--dry-run] status" >&2; exit 2')).translate('x'));
      expect(old.code).toBe('MASON_UNSUPPORTED_SCHEMA');
    });

    it('peek: an unknown ticket is not found, another refusal keeps its words', async () => {
      const answer = (json: string, code = 2) => make(fake.script(`p${json.length}`, `echo '${json}'; exit ${code}`)).read({ cmd: 'peek', key: 'ABC-1' });
      expect(await answer('{"ok":true,"key":"ABC-1"}', 0)).toEqual({ ok: true, key: 'ABC-1' });
      expect(await thrown(() => answer('{"ok":false,"code":"NOT_FOUND","message":"no"}'))).toBeInstanceOf(NotFoundError);
      const off = await thrown(() => answer('{"ok":false,"code":"NO_JIRA","message":"Jira is not connected"}'));
      expect([off.code, off.message]).toEqual(['MASON_REFUSED', 'Jira is not connected']);
    });

    describe('prDecision', () => {
      const sha = 'a'.repeat(40);
      const merge = { key: 'ABC-1', action: 'merge', child: 'c1', sha, acceptRisk: false } as const;

      it('builds the exact argv, with the text as one entry', async () => {
        const { cli, argsFile } = fake.logging('fe', '{"ok":true,"command":"x"}');
        const adapter = make(cli);
        await adapter.prDecision(merge);
        await adapter.prDecision({ ...merge, acceptRisk: true });
        await adapter.prDecision({ key: 'ABC-1', action: 'finish', child: 'c1', sha, text: 'use  "quotes"; rm -rf x' });
        await adapter.prDecision({ key: 'ABC-1', action: 'recheck', child: 'c2', sha, text: 'Is it safe?' });
        await adapter.prDecision({ key: 'ABC-1', action: 'send-review', child: 'c1', sha });
        // the argv is exact; the phrase is one entry, never split by spaces or read by a shell
        expect(lines(argsFile)).toEqual([
          'merge', 'ABC-1', 'c1', '--sha', sha, '--json',
          'merge', 'ABC-1', 'c1', '--sha', sha, '--json', '--accept-risk',
          'finish', 'ABC-1', 'c1', 'use  "quotes"; rm -rf x', '--sha', sha, '--json',
          'recheck', 'ABC-1', 'c2', 'Is it safe?', '--sha', sha, '--json',
          'send-review', 'ABC-1', 'c1', '--sha', sha, '--json',
        ]);
      });

      it.each([
        ['text that starts with a dash', { action: 'finish', text: '--accept-risk' }],
        ['text that starts with a dash after spaces', { action: 'recheck', text: '  -x' }],
        ['empty text', { action: 'finish', text: '   ' }],
        ['text with a line break', { action: 'finish', text: 'a\nb' }],
        ['text over 500 characters', { action: 'recheck', text: 'a'.repeat(501) }],
        ['a short sha', { action: 'merge', acceptRisk: false, sha: 'abc123' }],
        ['a child that is a flag', { action: 'merge', acceptRisk: false, child: '--json' }],
      ])('refuses %s before spawning', async (_name, over) => {
        const { cli, argsFile } = fake.logging('fe', '{"ok":true}');
        const err = await thrown(() => make(cli).prDecision({ ...merge, ...over } as never));
        // nothing reached the CLI
        expect(err).toBeInstanceOf(ValidationError);
        expect(lines(argsFile)).toEqual([]);
      });

      it('turns an engine refusal into MASON_REFUSED with its words and code', async () => {
        const cli = fake.script('fe', `echo '{"ok":false,"code":"OPEN_RISK","message":"1 open risk(s); add --accept-risk"}'; exit 2`);
        const err = await thrown(() => make(cli).prDecision(merge));
        // the engine's words reach the page, and the engine code is kept for it
        expect(err.code).toBe('MASON_REFUSED');
        expect(err.message).toBe('1 open risk(s); add --accept-risk');
        expect(err.details).toEqual({ refusal: 'OPEN_RISK' });
      });

      it.each([
        ['a lock or busy engine (exit 3)', 'exit 3', 'MASON_BUSY'],
        ['a crash', 'echo boom >&2; exit 1', 'MASON_CLI_ERROR'],
        ['exit 2 without the refusal JSON', 'echo "usage: x" >&2; exit 2', 'MASON_CLI_ERROR'],
        ['exit 0 without ok:true', 'echo "{}"', 'MASON_CLI_ERROR'],
      ])('%s', async (_name, body, code) => {
        // each case has its own code and none is taken for success
        expect((await thrown(() => make(fake.script('fe', body)).prDecision(merge))).code).toBe(code);
      });

      it('writes nothing when the server was started for a dry run', async () => {
        const { cli, argsFile } = fake.logging('fe', '{"ok":true}');
        const err = await thrown(() => make(cli, {}, { FLOW_DRY_RUN: '1' }).prDecision(merge));
        // refused like approve, and the CLI is not started
        expect(err.code).toBe('MASON_WRITES_DISABLED');
        expect(lines(argsFile)).toEqual([]);
      });
    });

    it('writes nothing real when the server was started for a dry run', async () => {
      const { cli, argsFile } = fake.logging('fe');
      const adapter = make(cli, {}, { FLOW_DRY_RUN: '1' });
      // Both writes are refused, the CLI is not started.
      expect((await thrown(() => adapter.decide('ABC-1-2', false))).code).toBe('MASON_WRITES_DISABLED');
      expect((await thrown(() => adapter.startRun('ABC-1'))).code).toBe('MASON_WRITES_DISABLED');
      expect(lines(argsFile)).toEqual([]);
    });

    it('gives a run its git, proxy and Docker settings, but no key', async () => {
      const cli = fake.script('fe', 'echo "$SSH_AUTH_SOCK|$HTTPS_PROXY|$ANTHROPIC_API_KEY|$GITHUB_TOKEN"');
      const run = await make(cli, {}, { SSH_AUTH_SOCK: '/s', HTTPS_PROXY: 'p', ANTHROPIC_API_KEY: 'k', GITHUB_TOKEN: 'g' }).startRun('ABC-1');
      // The two secrets stay empty.
      expect((await run.done).tail).toBe('/s|p||');
    });

    it('test: exact argv with the note as one entry, and an empty tail on success', async () => {
      const { cli, argsFile } = fake.logging('fe', '{"verdict":"pass"}');
      const adapter = make(cli);
      const run = await adapter.startTest('ABC-1', { child: 'c1', note: 'try "twice"; rm -rf x' });
      // the result is read with `explain`, not from the output
      expect(await run.done).toEqual({ exitCode: 0, tail: '' });
      await (await adapter.startTest('ABC-1', { child: 'c2' })).done;
      expect(lines(argsFile)).toEqual([
        'test', 'ABC-1', 'c1', '--json', '--note', 'try "twice"; rm -rf x',
        'test', 'ABC-1', 'c2', '--json',
      ]);
    });

    it('test: a refusal keeps only the sentence of Mason, another failure its output', async () => {
      const refusal = `echo '{"ok":false,"code":"TEST_NOT_DEPLOYED","message":"The deploy check is still running."}'; exit 2`;
      const refused = await (await make(fake.script('fe', refusal)).startTest('ABC-1', { child: 'c1' })).done;
      expect(refused).toEqual({ exitCode: 2, tail: 'The deploy check is still running.' });
      const crashed = await (await make(fake.script('crash', 'echo "boom" >&2; exit 1')).startTest('ABC-1', { child: 'c1' })).done;
      expect(crashed).toEqual({ exitCode: 1, tail: 'boom' });
    });

    it('test: refuses a flag, and a server started for a dry run, before spawning', async () => {
      const { cli, argsFile } = fake.logging('fe');
      expect(await thrown(() => make(cli).startTest('ABC-1', { child: 'c1', note: '--dry-run' }))).toBeInstanceOf(ValidationError);
      expect(await thrown(() => make(cli).startTest('ABC-1', { child: '--json' }))).toBeInstanceOf(ValidationError);
      expect(await thrown(() => make(cli).startTest('--dry-run', { child: 'c1' }))).toBeInstanceOf(ValidationError);
      expect((await thrown(() => make(cli, {}, { FLOW_DRY_RUN: '1' }).startTest('ABC-1', { child: 'c1' }))).code).toBe('MASON_WRITES_DISABLED');
      expect(lines(argsFile)).toEqual([]);
    });

    it('refuses a flag or a bad key before spawning', async () => {
      const { cli, argsFile } = fake.logging('fe');
      // `--all-push` matches the id pattern but is a flag that approves everything.
      expect(await thrown(() => make(cli).decide('--all-push', false))).toBeInstanceOf(ValidationError);
      expect(await thrown(() => make(cli).startRun('--dry-run'))).toBeInstanceOf(ValidationError);
      expect(lines(argsFile)).toEqual([]);
    });

    it.each([
      ['a closed item', 'echo "unknown inbox id: ABC-1-2" >&2; exit 2', 'MASON_ITEM_CLOSED'],
      ['a busy ticket', 'exit 3', 'MASON_BUSY'],
      ['any other failure', 'exit 1', 'MASON_CLI_ERROR'],
      ['a hanging command', 'sleep 30', 'MASON_TIMEOUT'],
    ])('approve: %s', async (_name, body, code) => {
      const err = await thrown(() => make(fake.script('fe', body), { decideTimeoutMs: 300 }).decide('ABC-1-2', false));
      // Each failure has its own code, none is taken for success.
      expect(err.code).toBe(code);
    });

    it('a run survives a lot of output, hides a token and can be cancelled', async () => {
      const token = 'ghp_' + 'a'.repeat(30);
      const big = await make(fake.script('fe', `head -c 5242880 /dev/zero | tr '\\0' 'a'\necho " end ${token}"\nexit 1`)).startRun('ABC-1');
      const res = await big.done;
      // 5 MiB do not kill the run; the page gets a short end without the token.
      expect(res.exitCode).toBe(1);
      expect(res.tail.length).toBeLessThanOrEqual(2000);
      expect(res.tail).toContain('end');
      expect(res.tail).not.toContain(token);
      const slow = await make(fake.script('slow', 'sleep 30')).startRun('ABC-1');
      slow.cancel();
      // Cancel ends the process at once; the result has no exit code.
      expect((await slow.done).exitCode).toBeNull();
    });
  });

  describe('shutdown', () => {
    it('killAllMasonChildren kills the live process group', async () => {
      const pidFile = join(fake.root, 'pid');
      const cli = fake.script('fe', `echo $$ > '${pidFile}'\nsleep 30`);
      const read = thrown(() => make(cli, { timeoutMs: 10_000 }).read({ cmd: 'status' }));
      for (let i = 0; i < 100 && lines(pidFile).length === 0; i++) await new Promise((r) => setTimeout(r, 20));
      killAllMasonChildren();
      // The read ends at once (not after 10 s) with a CLI error.
      expect((await read).code).toBe('MASON_CLI_ERROR');
      const pid = Number(lines(pidFile)[0]);
      let alive = true;
      for (let i = 0; i < 20 && alive; i++) {
        try {
          process.kill(pid, 0);
          await new Promise((r) => setTimeout(r, 50));
        } catch {
          alive = false;
        }
      }
      // The CLI process is gone.
      expect(alive).toBe(false);
    });
  });
});

describe('MockMasonCli', () => {
  it('records calls and throws Error values', async () => {
    const mock = new MockMasonCli({ status: { tickets: [] }, explain: { 'ABC-1': new Error('boom') } });
    // A plain value is returned and the call is recorded.
    expect(await mock.read({ cmd: 'status' })).toEqual({ tickets: [] });
    // An Error value is thrown.
    await expect(mock.read({ cmd: 'explain', key: 'ABC-1' })).rejects.toThrow('boom');
    expect(mock.calls).toEqual([{ cmd: 'status' }, { cmd: 'explain', key: 'ABC-1' }]);
  });
});
