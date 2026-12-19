import { describe, it, expect, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import type { SecretsProvider } from '../src/domain/ports/secrets.js';
import type { GitHubClient } from '../src/domain/ports/github.js';

const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

function fakeSecrets(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  const secrets = {
    get: vi.fn(async (k: string) => store.get(k)),
    set: vi.fn(async (k: string, v: string) => {
      store.set(k, v);
    }),
  } as unknown as SecretsProvider & { set: ReturnType<typeof vi.fn> };
  return { store, secrets };
}

const ghOk = { currentLogin: async () => 'work-bot' } as unknown as GitHubClient;

describe('work profile: settings routes (no DB)', () => {
  it('github_work with a candidate key is saved to GITHUB_TOKEN_WORK, not GITHUB_TOKEN', async () => {
    const { store, secrets } = fakeSecrets({ GITHUB_TOKEN: 'ghp_personal' });
    const app = await buildApp({ config, overrides: { secrets, github: ghOk } });
    const res = await app.inject({
      method: 'POST',
      url: '/settings/test-connection',
      payload: { provider: 'github_work', key: 'ghp_work_new' },
    });
    // The work key goes to its own slot; the personal token stays untouched.
    expect(res.json()).toMatchObject({ provider: 'github_work', ok: true });
    expect(secrets.set).toHaveBeenCalledWith('GITHUB_TOKEN_WORK', 'ghp_work_new');
    expect(store.get('GITHUB_TOKEN')).toBe('ghp_personal');
    await app.close();
  });

  it('a failed github_work check is not saved and the message never contains the key', async () => {
    const { secrets } = fakeSecrets();
    const github = {
      currentLogin: async () => {
        throw new Error('Bad credentials for ghp_secret_work');
      },
    } as unknown as GitHubClient;
    const app = await buildApp({ config, overrides: { secrets, github } });
    const res = await app.inject({
      method: 'POST',
      url: '/settings/test-connection',
      payload: { provider: 'github_work', key: 'ghp_secret_work' },
    });
    const body = res.json() as { ok: boolean; message: string };
    // The SDK echoed the key; it must be redacted.
    expect(body.ok).toBe(false);
    expect(body.message).not.toContain('ghp_secret_work');
    expect(secrets.set).not.toHaveBeenCalled();
    await app.close();
  });

  it('github_work without a key tests the saved work token via the work client', async () => {
    const { secrets } = fakeSecrets({ GITHUB_TOKEN_WORK: 'ghp_saved_work' });
    const tokens: string[] = [];
    const app = await buildApp({
      config,
      overrides: {
        secrets,
        githubFactory: (token: string) => {
          tokens.push(token);
          return ghOk;
        },
      },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/settings/test-connection',
      payload: { provider: 'github_work' },
    });
    // The client was built from the work slot token.
    expect(res.json()).toMatchObject({ ok: true });
    expect(tokens).toEqual(['ghp_saved_work']);
    await app.close();
  });

  it('GET /settings/secrets-status has github_work as a boolean and returns no values', async () => {
    const { secrets } = fakeSecrets({ GITHUB_TOKEN_WORK: 'ghp_value_must_not_leak' });
    const app = await buildApp({ config, overrides: { secrets } });
    const res = await app.inject({ method: 'GET', url: '/settings/secrets-status' });
    // Only booleans are exposed.
    expect(res.statusCode).toBe(200);
    expect(res.json().github_work).toBe(true);
    expect(res.body).not.toContain('ghp_value_must_not_leak');
    await app.close();
  });
});
