import { spawn } from 'node:child_process';
import { access, constants as fsConstants, open, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import {
  MASON_CHILD_ID_RE,
  MASON_ITEM_ID_RE,
  MASON_KEY_RE,
  MASON_SHOT_FILE_RE,
  MasonPrDecisionBody,
  MasonTestBody,
  type MasonCli,
  type MasonPrDecisionCommand,
  type MasonReadCommand,
  type MasonRunHandle,
} from '@devdigest/shared/contracts/mason.js';
import { MasonCliError } from '../../platform/mason-errors.js';
import { NotFoundError, ValidationError } from '../../platform/errors.js';
import { excerptHead, redactText } from '../../platform/redact-text.js';
import {
  ARCHIVE_NOTE,
  DECIDE_TIMEOUT_MS,
  DEFAULT_CLI_PATH,
  DEFAULT_FLOW_HOME,
  ENV_ALLOWLIST_NAMES,
  ENV_ALLOWLIST_PREFIXES,
  ENV_DENYLIST_NAMES,
  ERROR_TEXT_MAX,
  MAX_CONCURRENT_READS,
  MAX_SHOT_BYTES,
  MAX_STDERR_BYTES,
  MAX_STDOUT_BYTES,
  PNG_SIGNATURE,
  QUEUE_WAIT_TIMEOUT_MS,
  RECHECK_TIMEOUT_MS,
  READ_TIMEOUT_MS,
  RUN_ENV_NAMES,
  RUN_TAIL_MAX,
  STDOUT_HINT,
  TRANSLATE_TIMEOUT_MS,
} from './constants.js';

export interface ProcessMasonCliOptions {
  /** From `config.masonCliPath` (env FLOW_ENGINE, read once). No per-call path exists. */
  cliPath?: string | null;
  timeoutMs?: number;
  decideTimeoutMs?: number;
  maxStdoutBytes?: number;
  maxConcurrent?: number;
  /** Max wait for a free slot; then MASON_BUSY and the queued read never spawns. */
  queueTimeoutMs?: number;
  /** Source of the env allowlist. Defaults to `process.env`. */
  baseEnv?: NodeJS.ProcessEnv;
}

/** Closed switch: the only argv `read` can ever build. Never `--dry-run`. */
function buildArgs(cmd: MasonReadCommand): string[] {
  switch (cmd.cmd) {
    case 'status':
      return ['status', '--json'];
    case 'inbox':
      return ['inbox', '--json'];
    case 'explain':
    case 'peek':
    case 'board': {
      if (typeof cmd.key !== 'string' || !MASON_KEY_RE.test(cmd.key)) {
        throw new ValidationError('Invalid ticket key');
      }
      return [cmd.cmd, cmd.key, '--json'];
    }
    default:
      throw new ValidationError('Unsupported Mason command');
  }
}

function isAllowedEnvName(name: string): boolean {
  if (ENV_DENYLIST_NAMES.includes(name)) return false;
  return (
    ENV_ALLOWLIST_NAMES.includes(name) || ENV_ALLOWLIST_PREFIXES.some((p) => name.startsWith(p))
  );
}

/** Replace the user's home folder with `~` (paths in stderr / details, AC-40). */
function tildeHome(text: string): string {
  const home = homedir();
  return home.length > 1 ? text.split(home).join('~') : text;
}

/** The `{ok, code, message}` an engine command prints with `--json`; null when the output is no JSON. */
function parseObject(stdout: string): Record<string, unknown> | null {
  try {
    return JSON.parse(stdout) as Record<string, unknown> | null;
  } catch {
    return null;
  }
}

function killGroup(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    /* already gone */
  }
}

/** Process groups of live CLI children (the child is a group leader: `detached: true`). */
// shortcut: a pid leaves this set on 'close' (pipes closed), not on 'exit'. A grandchild in another group that
// keeps a pipe open leaves a short window where the pid could be reused; removing it on 'exit' instead would stop
// killing same-group grandchildren on shutdown. Accepted for a local single-user tool (review 2026-12-20).
const liveGroups = new Set<number>();
let exitHookInstalled = false;

/** Kill every live CLI process group. Used on Fastify close and on process exit. */
export function killAllMasonChildren(): void {
  for (const pid of liveGroups) killGroup(pid);
  liveGroups.clear();
}

function installExitHook(): void {
  if (exitHookInstalled) return;
  exitHookInstalled = true;
  process.on('exit', killAllMasonChildren);
}

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export class ProcessMasonCli implements MasonCli {
  private readonly cliPath: string;
  private readonly timeoutMs: number;
  private readonly decideTimeoutMs: number;
  private readonly maxStdoutBytes: number;
  private readonly maxConcurrent: number;
  private readonly queueTimeoutMs: number;
  private readonly baseEnv: NodeJS.ProcessEnv;
  private running = 0;
  private waiters: Array<() => void> = [];

  constructor(opts: ProcessMasonCliOptions = {}) {
    this.cliPath = opts.cliPath || DEFAULT_CLI_PATH;
    this.timeoutMs = opts.timeoutMs ?? READ_TIMEOUT_MS;
    this.decideTimeoutMs = opts.decideTimeoutMs ?? DECIDE_TIMEOUT_MS;
    this.maxStdoutBytes = opts.maxStdoutBytes ?? MAX_STDOUT_BYTES;
    this.maxConcurrent = opts.maxConcurrent ?? MAX_CONCURRENT_READS;
    this.queueTimeoutMs = opts.queueTimeoutMs ?? QUEUE_WAIT_TIMEOUT_MS;
    this.baseEnv = opts.baseEnv ?? process.env;
  }

  async read(cmd: MasonReadCommand): Promise<unknown> {
    // Validate first: a bad key must never reach spawn.
    const args = buildArgs(cmd);
    const env = await this.prepare();

    await this.acquire();
    let res: RunResult;
    try {
      res = await this.run(args, env, { timeoutMs: this.timeoutMs });
    } finally {
      this.release();
    }
    return this.interpret(cmd, res);
  }

  async decide(itemId: string, reject: boolean, noDevdigest = false): Promise<void> {
    if (!MASON_ITEM_ID_RE.test(itemId) || itemId.startsWith('-')) throw new ValidationError('Invalid item id');
    this.refuseDryRun();
    const env = await this.prepare();
    const flags = [...(reject ? ['--reject'] : []), ...(noDevdigest ? ['--no-devdigest'] : [])];
    const res = await this.run(['approve', itemId, ...flags], env, { timeoutMs: this.decideTimeoutMs });
    if (res.code === 0) return;
    if (/^unknown inbox id:/m.test(res.stderr)) {
      throw new MasonCliError('MASON_ITEM_CLOSED', 'This item is already closed');
    }
    throw this.failure(res);
  }

  async prDecision(cmd: MasonPrDecisionCommand): Promise<Record<string, unknown>> {
    // The same rules as the route, again: this is the last stop before spawn.
    const parsed = MasonPrDecisionBody.safeParse(cmd);
    if (!parsed.success || !MASON_KEY_RE.test(cmd.key)) throw new ValidationError('Invalid PR decision');
    const c = parsed.data;
    const args =
      c.action === 'merge'
        ? ['merge', cmd.key, c.child, '--sha', c.sha, '--json', ...(c.acceptRisk ? ['--accept-risk'] : [])]
        : c.action === 'send-review'
          ? ['send-review', cmd.key, c.child, '--sha', c.sha, '--json']
          : [c.action, cmd.key, c.child, c.text, '--sha', c.sha, '--json'];
    this.refuseDryRun();
    const env = await this.prepare();
    const res = await this.run(args, env, { timeoutMs: c.action === 'recheck' ? RECHECK_TIMEOUT_MS : this.decideTimeoutMs });
    const out = parseObject(res.stdout);
    if (res.code === 0 && out?.ok === true) return out;
    if (res.code === 2 && out?.ok === false && typeof out.code === 'string') {
      const words = redactText(tildeHome(typeof out.message === 'string' ? out.message : out.code), ERROR_TEXT_MAX);
      throw new MasonCliError('MASON_REFUSED', words, { refusal: out.code.slice(0, 40) });
    }
    throw this.failure(res);
  }

  async ticketCommand(cmd: 'close' | 'reopen' | 'resume' | 'restart', key: string): Promise<void> {
    if (!MASON_KEY_RE.test(key)) throw new ValidationError('Invalid ticket key');
    this.refuseDryRun();
    const env = await this.prepare();
    const res = await this.run([cmd, key, ...(cmd === 'close' ? ['--note', ARCHIVE_NOTE] : [])], env, { timeoutMs: this.decideTimeoutMs });
    if (res.code === 0) return;
    if (res.code === 2) throw new MasonCliError('MASON_REFUSED', redactText(tildeHome(res.stderr), ERROR_TEXT_MAX).trim());
    throw this.failure(res);
  }

  async translate(text: string): Promise<string> {
    const env = await this.prepare();
    // on stdin: an argument is visible to every program on the computer
    const res = await this.run(['translate', '--json'], env, { timeoutMs: TRANSLATE_TIMEOUT_MS, input: text });
    const out = parseObject(res.stdout);
    if (res.code === 0 && typeof out?.text === 'string') return out.text;
    if (typeof out?.message === 'string') throw new MasonCliError('MASON_REFUSED', redactText(tildeHome(out.message), ERROR_TEXT_MAX));
    // an engine without `translate` prints its general usage line
    if (/^usage: flow-engine /m.test(res.stderr)) throw new MasonCliError('MASON_UNSUPPORTED_SCHEMA', 'flow-engine has no translate command, update it');
    throw this.failure(res);
  }

  async readTestShot(key: string, child: string, file: string): Promise<Buffer> {
    const refused = () => new NotFoundError('Screenshot not found');
    if (!MASON_KEY_RE.test(key) || !MASON_CHILD_ID_RE.test(child) || !MASON_SHOT_FILE_RE.test(file)) throw refused();
    try {
      const dir = join(await realpath(this.flowHome()), 'tickets', key, 'build', child, 'test-shots');
      const real = await realpath(join(dir, file));
      // a symlink anywhere below FLOW_HOME that leads out of this folder changes the parent
      if (dirname(real) !== dir) throw refused();
      // NONBLOCK: opening a pipe must not hang the request
      const handle = await open(real, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK);
      try {
        const info = await handle.stat();
        if (!info.isFile() || info.size > MAX_SHOT_BYTES) throw refused();
        const bytes = await handle.readFile();
        if (!bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) throw refused();
        return bytes;
      } finally {
        await handle.close();
      }
    } catch {
      // one answer for every reason: a file system error holds a path
      throw refused();
    }
  }

  async startRun(key: string): Promise<MasonRunHandle> {
    if (!MASON_KEY_RE.test(key)) throw new ValidationError('Invalid ticket key');
    return this.background(['run', key], (r) => `${r.stdout}\n${r.stderr}`);
  }

  async startTest(key: string, body: MasonTestBody): Promise<MasonRunHandle> {
    // The same rules as the route, again: this is the last stop before spawn.
    const parsed = MasonTestBody.safeParse(body);
    if (!parsed.success || !MASON_KEY_RE.test(key)) throw new ValidationError('Invalid test request');
    const { child, note } = parsed.data;
    return this.background(['test', key, child, '--json', ...(note ? ['--note', note] : [])], (r) => {
      // the result is read with `explain`; a refusal is `{ok:false, message}` on stdout
      if (r.code === 0) return '';
      const out = parseObject(r.stdout);
      return out?.ok === false && typeof out.message === 'string' ? out.message : `${r.stdout}\n${r.stderr}`;
    });
  }

  /** A long command without a time limit; `ending` picks the text the page keeps. */
  private async background(args: string[], ending: (r: RunResult) => string): Promise<MasonRunHandle> {
    this.refuseDryRun();
    const env = await this.prepare();
    for (const name of RUN_ENV_NAMES) {
      if (this.baseEnv[name] !== undefined) env[name] = this.baseEnv[name];
    }
    let pid: number | undefined;
    const tail = (text: string) => redactText(tildeHome(text), Infinity).trim().slice(-RUN_TAIL_MAX);
    const done = this.run(args, env, { timeoutMs: null, onSpawn: (p) => (pid = p) }).then(
      (r) => ({ exitCode: r.code, tail: tail(ending(r)) }),
      (e: unknown) => ({ exitCode: null, tail: tail(e instanceof Error ? e.message : 'run failed') }),
    );
    return {
      done,
      // Only while the group is ours: after the end the pid can belong to another program.
      cancel: () => {
        if (pid !== undefined && liveGroups.has(pid)) killGroup(pid);
      },
    };
  }

  /** The variable is not forwarded, so a write would be real although the owner asked for a dry run. */
  private refuseDryRun(): void {
    if (this.baseEnv.FLOW_DRY_RUN !== '1') return;
    throw new MasonCliError('MASON_WRITES_DISABLED', 'The server was started with FLOW_DRY_RUN=1, so the Mason buttons are off');
  }

  private async prepare(): Promise<NodeJS.ProcessEnv> {
    await this.checkCli();
    const flowHome = this.flowHome();
    await this.checkHome(flowHome);
    return this.buildEnv(flowHome);
  }

  private flowHome(): string {
    return this.baseEnv.FLOW_HOME || DEFAULT_FLOW_HOME;
  }

  private async checkCli(): Promise<void> {
    const fail = () =>
      new MasonCliError('MASON_NOT_INSTALLED', 'flow-engine CLI not found or not executable', {
        cliPath: tildeHome(this.cliPath),
      });
    if (!isAbsolute(this.cliPath)) throw fail();
    try {
      await access(this.cliPath, fsConstants.X_OK);
      if (!(await stat(this.cliPath)).isFile()) throw fail();
    } catch {
      throw fail();
    }
  }

  private async checkHome(flowHome: string): Promise<void> {
    try {
      if ((await stat(flowHome)).isDirectory()) return;
    } catch {
      /* fall through */
    }
    throw new MasonCliError('MASON_HOME_MISSING', 'Mason home folder does not exist', {
      flowHome: tildeHome(flowHome),
    });
  }

  private buildEnv(flowHome: string): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = {};
    for (const [name, value] of Object.entries(this.baseEnv)) {
      if (value !== undefined && isAllowedEnvName(name)) env[name] = value;
    }
    env.FLOW_HOME = flowHome;
    return env;
  }

  private acquire(): Promise<void> {
    if (this.running < this.maxConcurrent) {
      this.running++;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const waiter = () => {
        clearTimeout(timer);
        resolve();
      };
      // The caller gives up: leave the queue so the slot is never handed to a dead request.
      const timer = setTimeout(() => {
        const i = this.waiters.indexOf(waiter);
        if (i >= 0) this.waiters.splice(i, 1);
        reject(new MasonCliError('MASON_BUSY', 'flow-engine is busy, try again'));
      }, this.queueTimeoutMs);
      this.waiters.push(waiter);
    });
  }

  private release(): void {
    const next = this.waiters.shift();
    if (next)
      next(); // the slot passes to the next waiter
    else this.running--;
  }

  /**
   * The timeout clock starts here, at spawn, not while queued for a slot. Without a timeout the output
   * keeps only its end: a long paid run must not die because it printed much.
   */
  private run(
    args: string[],
    env: NodeJS.ProcessEnv,
    opts: { timeoutMs: number | null; onSpawn?: (pid: number) => void; input?: string },
  ): Promise<RunResult> {
    const { timeoutMs } = opts;
    return new Promise((resolve, reject) => {
      let child;
      try {
        child = spawn(this.cliPath, args, {
          shell: false,
          detached: true,
          stdio: 'pipe',
          env,
        });
      } catch (e) {
        reject(this.spawnError(e));
        return;
      }
      // a child that ends before it reads its input closes the pipe: its exit code tells the reason
      child.stdin.on('error', () => {});
      child.stdin.end(opts.input);
      const pid = child.pid;
      if (pid !== undefined) {
        liveGroups.add(pid);
        installExitHook();
        opts.onSpawn?.(pid);
      }
      let settled = false;
      const settle = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (pid !== undefined) liveGroups.delete(pid);
        fn();
      };
      const timer = timeoutMs === null ? undefined : setTimeout(() => {
        killGroup(pid);
        settle(() =>
          reject(
            new MasonCliError('MASON_TIMEOUT', `flow-engine did not answer in ${timeoutMs} ms`),
          ),
        );
      }, timeoutMs);

      const out: Buffer[] = [];
      let outBytes = 0;
      let errText = '';
      child.stdout.on('data', (chunk: Buffer) => {
        outBytes += chunk.length;
        if (timeoutMs === null) {
          out.splice(0, out.length, Buffer.concat([...out, chunk]).subarray(-MAX_STDERR_BYTES));
          return;
        }
        if (outBytes > this.maxStdoutBytes) {
          killGroup(pid);
          settle(() =>
            reject(new MasonCliError('MASON_BAD_OUTPUT', 'flow-engine output is too large')),
          );
          return;
        }
        out.push(chunk);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        errText += chunk.toString('utf8');
        if (errText.length > MAX_STDERR_BYTES) errText = errText.slice(-MAX_STDERR_BYTES); // keep the tail
      });
      const streamError = () => {
        killGroup(pid);
        settle(() =>
          reject(new MasonCliError('MASON_CLI_ERROR', 'flow-engine output stream failed')),
        );
      };
      child.stdout.on('error', streamError);
      child.stderr.on('error', streamError);
      child.on('error', (e) => {
        killGroup(pid);
        settle(() => reject(this.spawnError(e)));
      });
      child.on('close', (code) => {
        settle(() =>
          resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: errText }),
        );
      });
    });
  }

  private spawnError(e: unknown): MasonCliError {
    const code = (e as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT' || code === 'EACCES') {
      return new MasonCliError('MASON_NOT_INSTALLED', 'flow-engine CLI could not be started', {
        cliPath: tildeHome(this.cliPath),
      });
    }
    return new MasonCliError('MASON_CLI_ERROR', 'flow-engine could not be started');
  }

  private interpret(cmd: MasonReadCommand, res: RunResult): unknown {
    if (res.code === 0) {
      try {
        return JSON.parse(res.stdout);
      } catch {
        throw new MasonCliError(
          'MASON_BAD_OUTPUT',
          `flow-engine returned invalid JSON; ${STDOUT_HINT}`,
          { excerpt: excerptHead(tildeHome(res.stdout), ERROR_TEXT_MAX) },
        );
      }
    }
    // Per line: a warning line may come before the message.
    if (res.code === 2 && cmd.cmd === 'explain' && /^no such ticket:/m.test(res.stderr)) {
      throw new NotFoundError('Ticket not found');
    }
    if (res.code === 2 && cmd.cmd === 'peek') {
      const out = parseObject(res.stdout);
      if (out?.code === 'NOT_FOUND') throw new NotFoundError('Jira has no such ticket');
      if (typeof out?.message === 'string') throw new MasonCliError('MASON_REFUSED', redactText(tildeHome(out.message), ERROR_TEXT_MAX));
    }
    if (res.code === 2 && cmd.cmd === 'board') {
      if (/^no such Epic:/m.test(res.stderr)) throw new NotFoundError('Epic not found');
      // An engine without `board` prints its general usage line.
      if (/^usage: flow-engine \[--dry-run\] status/m.test(res.stderr)) {
        throw new MasonCliError('MASON_UNSUPPORTED_SCHEMA', 'flow-engine has no board command');
      }
    }
    throw this.failure(res);
  }

  private failure(res: RunResult): MasonCliError {
    if (res.code === 3) return new MasonCliError('MASON_BUSY', 'flow-engine is busy, try again');
    const tail = redactText(tildeHome(res.stderr), ERROR_TEXT_MAX);
    return new MasonCliError('MASON_CLI_ERROR', `flow-engine failed: ${tail}`, {
      exitCode: res.code ?? undefined,
      excerpt: tail,
    });
  }
}
