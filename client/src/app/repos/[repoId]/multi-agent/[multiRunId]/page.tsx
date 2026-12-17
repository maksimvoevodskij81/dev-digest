import { MultiAgentHomeView } from "../_components/MultiAgentHomeView";

/* Route: /repos/:repoId/multi-agent/:multiRunId. Thin entry. */
export default async function MultiRunPage({ params }: { params: Promise<{ repoId: string; multiRunId: string }> }) {
  const { repoId, multiRunId } = await params;
  return <MultiAgentHomeView repoId={repoId} multiRunId={multiRunId} />;
}
