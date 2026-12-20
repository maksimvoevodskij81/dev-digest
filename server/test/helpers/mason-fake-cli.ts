import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Temp dir with small `#!/bin/sh` fake CLIs. Paths are baked into the script text (the env is allowlisted). */
export class FakeCliDir {
  readonly root = mkdtempSync(join(tmpdir(), 'mason-fake-'));
  readonly home = join(this.root, 'home');

  constructor() {
    mkdirSync(this.home);
  }

  path(name: string): string {
    return join(this.root, name);
  }

  /** Write an executable script. `body` runs after the shebang. */
  script(name: string, body: string, mode = 0o755): string {
    const file = this.path(name);
    writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode });
    chmodSync(file, mode);
    return file;
  }

  /** Fake that logs each argv entry on its own line to `<name>.args` and prints `stdout`. */
  logging(name: string, stdout = '{}'): { cli: string; argsFile: string } {
    const argsFile = this.path(`${name}.args`);
    const cli = this.script(name, `for a in "$@"; do echo "$a" >> '${argsFile}'; done\necho '${stdout}'`);
    return { cli, argsFile };
  }

  cleanup(): void {
    rmSync(this.root, { recursive: true, force: true });
  }
}
