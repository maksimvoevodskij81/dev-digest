import { AgentEvalDashboardView } from "../_components/AgentEvalDashboardView";

/* Route: /evals/agents/:agentId. Thin entry; the view owns data and state. */
export default async function AgentEvalDashboardPage({ params }: { params: Promise<{ agentId: string }> }) {
  const { agentId } = await params;
  return <AgentEvalDashboardView agentId={agentId} />;
}
