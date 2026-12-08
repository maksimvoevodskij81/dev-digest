import type { ResolvedProjectDoc } from '@devdigest/shared/contracts/project-context.js';

/** Structural port over `ProjectContextService.resolveForAgent` (PC AC-39: callers never re-resolve). */
export interface ProjectDocsResolver {
  resolveForAgent(
    ws: string,
    agentId: string,
    repo: { id: string; clonePath: string | null },
    opts?: { budget?: number | null },
  ): Promise<ResolvedProjectDoc[]>;
}

export interface BriefSpecsLog {
  warn(obj: Record<string, unknown>, msg?: string): void;
}

export interface BriefSpecsAgent {
  id: string;
  name: string;
}

export interface CollectBriefSpecsInput {
  ws: string;
  repo: { id: string; clonePath: string | null };
  agents: BriefSpecsAgent[];
  resolver: ProjectDocsResolver;
  log: BriefSpecsLog;
}

export interface BriefSpecsResult {
  /** false when the resolver threw: the brief is built without specs (AC-35). */
  available: boolean;
  docs: ResolvedProjectDoc[];
}

function compareAgents(a: BriefSpecsAgent, b: BriefSpecsAgent): number {
  if (a.name < b.name) return -1;
  if (a.name > b.name) return 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Union of the Project Context documents of all given (enabled) agents, unbudgeted.
 * Agents are visited by name then id (the repository list has no ORDER BY); each agent's resolve
 * order and skip reasons are kept; a path seen first wins (AC-34, AC-34a).
 */
export async function collectBriefSpecs(input: CollectBriefSpecsInput): Promise<BriefSpecsResult> {
  const { ws, repo, agents, resolver, log } = input;
  const seen = new Set<string>();
  const docs: ResolvedProjectDoc[] = [];
  try {
    for (const agent of [...agents].sort(compareAgents)) {
      const resolved = await resolver.resolveForAgent(ws, agent.id, repo, { budget: null });
      for (const doc of resolved) {
        if (seen.has(doc.path)) continue;
        seen.add(doc.path);
        docs.push(doc);
      }
    }
  } catch (err) {
    log.warn(
      { ws, repoId: repo.id, error: err instanceof Error ? err.message : String(err) },
      'brief: project context resolve failed, continuing without specs',
    );
    return { available: false, docs: [] };
  }
  return { available: true, docs };
}
