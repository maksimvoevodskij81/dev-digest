import 'dotenv/config';
import { z } from 'zod';
import { homedir } from 'node:os';
import { join, isAbsolute, resolve } from 'node:path';

/**
 * Central, zod-validated environment config. Loaded once at startup.
 *
 * NOTE: secret keys (OPENAI/ANTHROPIC/OPENROUTER/GITHUB_TOKEN) are deliberately
 * NOT in this schema. Feature code must access secrets through SecretsProvider,
 * never via process.env or AppConfig — the SecretsProvider is the one chokepoint
 * that reads process.env directly (see adapters/secrets/local.ts). Listing them
 * here would be dead config that never reaches AppConfig.
 */
const EnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .default('postgres://devdigest:devdigest@localhost:5432/devdigest'),
  // Memory/RAG embeddings run on OpenAI (text-embedding-3-small, 1536-dim — the
  // pgvector columns are locked to that). Default OFF so the app makes ZERO
  // OpenAI requests; set EMBEDDINGS_ENABLED=true to turn memory retrieval on.
  EMBEDDINGS_ENABLED: z.string().optional(),
  // repo-intel facade (Tier 1). Default ON — reviews get repo skeleton +
  // callers context. Set REPO_INTEL_ENABLED=false to opt out, in which case
  // every consumer degrades to ripgrep-identical behavior (acceptance #10).
  // Note: even when on, sections only populate once the repo is indexed; an
  // unindexed repo degrades gracefully. Per-agent override: agents.repo_intel.
  REPO_INTEL_ENABLED: z.string().optional(),
  // Intent layer: fetch external https:// links found in a PR body. Default ON;
  // INTENT_EXTERNAL_FETCH_ENABLED=false disables all outbound reference fetches.
  INTENT_EXTERNAL_FETCH_ENABLED: z.string().optional(),
  // Project context: JSON array of document-root globs, e.g.
  // PROJECT_CONTEXT_ROOTS='["**/{specs,docs,insights}/**/*.md","adr/**/*.md"]'.
  // Unset/empty -> built-in defaults. Glob syntax is validated by the service.
  PROJECT_CONTEXT_ROOTS: z.string().optional(),
  API_PORT: z.coerce.number().int().default(3001),
  // S2 (security hardening) — the API has no authentication, so it
  // binds to loopback by default. Binding anything wider (e.g. 0.0.0.0 inside
  // a container) exposes every route to the network: only do it behind your
  // own access control, and list the hostnames clients will use in
  // API_ALLOWED_HOSTS or the Host check rejects them.
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_ALLOWED_HOSTS: z.string().optional(),
  WEB_PORT: z.coerce.number().int().default(3000),
  DEVDIGEST_CLONE_DIR: z.string().optional(),
  /**
   * Root for local state (secrets.json + default clone dir). Default ~/.devdigest.
   * Set it to run a second, isolated instance (e.g. work vs course) with its own
   * keys and clones.
   */
  DEVDIGEST_HOME: z.string().optional(),
  /** Path to the flow-engine CLI (Mason cockpit). Read once at start; no UI setting. */
  FLOW_ENGINE: z.string().optional(),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // `.env` (and .env.example) ship `LOG_LEVEL=` empty; an empty string is not a
  // valid enum member, so coerce '' → undefined to fall through to the default.
  LOG_LEVEL: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
  ),
});

export type AppConfig = {
  databaseUrl: string;
  apiPort: number;
  /** Interface the API listens on. Loopback unless API_HOST says otherwise. */
  apiHost: string;
  /**
   * Hostnames (no port, lowercase) accepted in the `Host` header — the
   * DNS-rebinding guard in `platform/local-only.ts`.
   */
  allowedHosts: string[];
  /** Browser origins allowed to call the API (CORS + Origin check). */
  allowedOrigins: string[];
  webPort: number;
  /** Absolute path where repos are cloned ($DEVDIGEST_HOME/workspace, default ~/.devdigest/workspace). */
  cloneDir: string;
  /** Absolute path to the writable secrets store (BYO keys from the UI). */
  secretsPath: string;
  nodeEnv: 'development' | 'test' | 'production';
  logLevel: string;
  /** Allowed CORS origin for the Next.js dev server. */
  webOrigin: string;
  /** Whether memory/RAG embeddings (OpenAI) are enabled. Default false. */
  embeddingsEnabled: boolean;
  /**
   * Whether the repo-intel facade (Tier 1: phantom-gate, callers-in-prompt) is
   * active. Default ON — set REPO_INTEL_ENABLED=false to opt out, in which case
   * every facade method returns its degraded result (`[]`) so consumers behave
   * EXACTLY like the ripgrep-only baseline.
   */
  repoIntelEnabled: boolean;
  /** Whether the intent layer may fetch external https:// references. Default true. */
  externalFetchEnabled: boolean;
  /** Project-context document roots (globs). `null` -> DEFAULT_PROJECT_CONTEXT_ROOTS. */
  projectContextRoots: string[] | null;
  /** Mason CLI path from env FLOW_ENGINE; null/undefined -> adapter default. */
  masonCliPath?: string | null;
};

const RootsSchema = z.array(z.string().min(1)).min(1);

function parseProjectContextRoots(raw: string | undefined): string[] | null {
  if (raw === undefined || raw.trim() === '') return null;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error('PROJECT_CONTEXT_ROOTS must be a JSON array of glob strings, e.g. ["adr/**/*.md"]');
  }
  const res = RootsSchema.safeParse(json);
  if (!res.success) {
    throw new Error('PROJECT_CONTEXT_ROOTS must be a non-empty JSON array of non-empty glob strings');
  }
  return res.data;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.parse(env);
  // `||`, not `??`: an empty `DEVDIGEST_HOME=` line must not resolve to the cwd.
  // A leading `~/` is expanded here: dotenv does not do it.
  const homeRaw = (parsed.DEVDIGEST_HOME || join(homedir(), '.devdigest')).replace(
    /^~(?=\/|$)/,
    homedir(),
  );
  const home = isAbsolute(homeRaw) ? homeRaw : resolve(process.cwd(), homeRaw);
  const cloneDirRaw = parsed.DEVDIGEST_CLONE_DIR ?? join(home, 'workspace');
  const cloneDir = isAbsolute(cloneDirRaw) ? cloneDirRaw : resolve(process.cwd(), cloneDirRaw);
  return {
    databaseUrl: parsed.DATABASE_URL,
    apiPort: parsed.API_PORT,
    apiHost: parsed.API_HOST,
    allowedHosts: [
      'localhost',
      '127.0.0.1',
      '::1',
      ...(parsed.API_ALLOWED_HOSTS ?? '')
        .split(',')
        .map((h) => h.trim().toLowerCase())
        .filter((h) => h.length > 0),
    ],
    allowedOrigins: [`http://localhost:${parsed.WEB_PORT}`, `http://127.0.0.1:${parsed.WEB_PORT}`],
    webPort: parsed.WEB_PORT,
    cloneDir,
    secretsPath: join(home, 'secrets.json'),
    nodeEnv: parsed.NODE_ENV,
    logLevel: parsed.LOG_LEVEL ?? (parsed.NODE_ENV === 'test' ? 'silent' : 'info'),
    webOrigin: `http://localhost:${parsed.WEB_PORT}`,
    embeddingsEnabled: parsed.EMBEDDINGS_ENABLED === 'true',
    repoIntelEnabled: parsed.REPO_INTEL_ENABLED !== 'false',
    externalFetchEnabled: parsed.INTENT_EXTERNAL_FETCH_ENABLED !== 'false',
    projectContextRoots: parseProjectContextRoots(parsed.PROJECT_CONTEXT_ROOTS),
    masonCliPath: parsed.FLOW_ENGINE || null,
  };
}
