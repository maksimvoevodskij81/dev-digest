import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { api } from '../api.js';
import { resolveRepo } from '../resolve.js';
import type { Convention } from '../types.js';
import { safe } from './result.js';

export function registerGetConventions(server: McpServer) {
  server.registerTool(
    'get_conventions',
    {
      title: 'Get repository conventions',
      description:
        "Get a repository's coding conventions extracted by DevDigest (rule, category, evidence file:lines). " +
        'Use before writing or reviewing code in that repo. Accepted rules only by default.',
      inputSchema: {
        repo: z.string().describe('Repository as "owner/name"'),
        status: z.enum(['accepted', 'pending', 'all']).default('accepted').describe('Which rules to return'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    safe(async ({ repo, status }) => {
      const r = await resolveRepo(repo);
      const data = await api<{ scan: { scanned_at: string } | null; items: Convention[] }>(`/repos/${r.id}/conventions`);
      const items = data.items.filter((c) => (status === 'all' ? c.status !== 'rejected' : c.status === status));
      if (data.items.length === 0) {
        return { repo: r.full_name, conventions: [], next: 'No scan yet. Open Conventions in DevDigest and click Run Scan.' };
      }
      return {
        repo: r.full_name,
        scanned_at: data.scan?.scanned_at ?? null,
        conventions: items.map((c) => ({
          rule: c.rule,
          category: c.category,
          status: c.status,
          evidence: `${c.evidence_path}:${c.evidence_line_start}-${c.evidence_line_end}`,
        })),
      };
    }),
  );
}
