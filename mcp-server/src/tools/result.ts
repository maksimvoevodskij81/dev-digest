import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { ToolError } from '../api.js';

/** Structured success: compact JSON text (what the model reads). */
export function ok(data: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data) }] };
}

/** Tool-level error the agent can act on (isError keeps it out of the protocol error path). */
export function fail(err: unknown): CallToolResult {
  const message =
    err instanceof ToolError ? err.message : `Unexpected error: ${(err as Error)?.message ?? String(err)}`;
  return { isError: true, content: [{ type: 'text', text: message }] };
}

/** Wrap a handler so every thrown error becomes a readable tool error. */
export function safe<A>(fn: (args: A) => Promise<unknown>) {
  return async (args: A): Promise<CallToolResult> => {
    try {
      return ok(await fn(args));
    } catch (err) {
      return fail(err);
    }
  };
}
