import { MultiAgentHomeView } from "./_components/MultiAgentHomeView";

/* Route: /repos/:repoId/multi-agent?pr=<pr_id>&agents=<id,id>&new=1. Thin entry. */
export default async function MultiAgentPage({
  params,
  searchParams,
}: {
  params: Promise<{ repoId: string }>;
  searchParams: Promise<{ pr?: string; agents?: string; new?: string }>;
}) {
  const { repoId } = await params;
  const { pr, agents, new: isNew } = await searchParams;
  const agentIds = agents?.split(",").filter(Boolean);
  return <MultiAgentHomeView repoId={repoId} prId={pr} agentIds={agentIds} forceNew={isNew === "1"} />;
}
