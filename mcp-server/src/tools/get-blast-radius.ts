import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { resolvePull } from '../resolve.js';
import { safe } from './result.js';

/**
 * Honest stub (L04 lab). The L04 homework replaces the body with a call to
 * GET /pulls/:id/blast; the name, description and schema stay as they are.
 */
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
      const { repo: r } = await resolvePull(repo, pr_number); // still validates the PR
      return {
        pr: `${r.full_name}#${pr_number}`,
        implemented: false,
        next: 'Blast radius is not implemented yet in DevDigest. Read the diff and search callers with grep instead.',
      };
    }),
  );
}
