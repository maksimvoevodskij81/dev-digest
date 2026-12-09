import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { api } from '../api.js';
import { compactBlast } from '../format.js';
import { resolvePull } from '../resolve.js';
import type { BlastRadius } from '../types.js';
import { safe } from './result.js';

export function registerGetBlastRadius(server: McpServer) {
  server.registerTool(
    'get_blast_radius',
    {
      title: 'Get the blast radius of a PR',
      description:
        'Show what else in the repo a PR can break: symbols changed in the diff, their callers (file:line) ' +
        'and the HTTP endpoints and crons that depend on them. Read-only, no LLM call.',
      inputSchema: {
        repo: z.string().describe('Repository as "owner/name"'),
        pr_number: z.number().int().positive().describe('Pull request number, e.g. 3'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    safe(async ({ repo, pr_number }) => {
      const { repo: r, pull } = await resolvePull(repo, pr_number);
      const b = await api<BlastRadius>(`/pulls/${pull.id}/blast`);
      const out = { pr: `${r.full_name}#${pr_number}`, ...compactBlast(b) };
      if (!b.degraded) return out;
      return {
        ...out,
        next: `Index incomplete (${b.reason}). Ask the user to click Resync on the PR Overview, or POST /repos/${b.repo_id}/resync.`,
      };
    }),
  );
}
