import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { api, ToolError } from '../api.js';
import { compactReview, isDevdigestReview, latestPerAgent } from '../format.js';
import { resolvePull } from '../resolve.js';
import type { Review } from '../types.js';
import { safe } from './result.js';

export function registerGetFindings(server: McpServer) {
  server.registerTool(
    'get_findings',
    {
      title: 'Get the verdict of finished DevDigest reviews',
      description:
        'Get the stored verdict and findings of finished DevDigest reviews for a PR ' +
        '(newest review per agent). Pass run_id to get one specific run. Does not start a review.',
      inputSchema: {
        repo: z.string().describe('Repository as "owner/name"'),
        pr_number: z.number().int().positive().describe('Pull request number, e.g. 3'),
        agent: z.string().optional().describe('Only this agent (name), e.g. "Security Reviewer"'),
        run_id: z.string().optional().describe('Only this run (from run_agent_on_pr)'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    safe(async ({ repo, pr_number, agent, run_id }) => {
      const { repo: r, pull } = await resolvePull(repo, pr_number);
      const reviews = await api<Review[]>(`/pulls/${pull.id}/reviews`);
      const where = `${r.full_name}#${pr_number}`;

      if (run_id) {
        const one = reviews.find((x) => x.run_id === run_id);
        if (!one) throw new ToolError(`No finished review for run ${run_id} on ${where}. It may still be running; retry in a minute.`);
        return { pr: where, reviews: [compactReview(one)] };
      }
      let latest = latestPerAgent(reviews);
      if (agent) {
        latest = latest.filter((x) => x.agent_name.toLowerCase() === agent.trim().toLowerCase());
        if (latest.length === 0) {
          const names = [...new Set(reviews.filter(isDevdigestReview).map((x) => x.agent_name))].join(', ') || 'none';
          throw new ToolError(`No review by "${agent}" on ${where}. Agents with reviews: ${names}. Use run_agent_on_pr to run it.`);
        }
      }
      if (latest.length === 0) throw new ToolError(`${where} has no reviews yet. Use run_agent_on_pr to start one.`);
      return { pr: where, reviews: latest.map(compactReview) };
    }),
  );
}
