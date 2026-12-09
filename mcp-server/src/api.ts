/**
 * Thin HTTP client for the DevDigest Fastify API. The MCP server owns no
 * business logic: every tool is one or a few calls to these routes.
 */

export const API_URL = (process.env.DEVDIGEST_API_URL ?? 'http://localhost:3001').replace(/\/$/, '');
/** Max time one tool call may block (run_agent_on_pr waits for the review). */
export const TOOL_TIMEOUT_MS = Number(process.env.MCP_TOOL_TIMEOUT ?? 150_000);
const REQUEST_TIMEOUT_MS = 20_000;

/** An error whose message is safe and useful to show to the agent as-is. */
export class ToolError extends Error {}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init?.method ?? 'GET',
      headers: init?.body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ToolError(
      `DevDigest API is not reachable at ${API_URL}. Start it with "cd server && pnpm dev", then retry.`,
    );
  }
  if (!res.ok) {
    // Do not forward the raw body: server errors can carry SQL or stack details.
    if (res.status === 404) throw new ToolError(`DevDigest API: not found (${path}).`);
    if (res.status === 429) throw new ToolError('DevDigest API rate limit hit. Wait a minute and retry.');
    throw new ToolError(`DevDigest API error ${res.status} on ${init?.method ?? 'GET'} ${path}.`);
  }
  return (await res.json()) as T;
}
