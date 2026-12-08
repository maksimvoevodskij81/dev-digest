import { ProjectContextView } from "./_components/ProjectContextView";

/* Route: /repos/:repoId/project-context (Project Context). Thin route entry:
   reads the repo id and renders the view (document list + "Attached to" panel). */
export default async function ProjectContextPage({ params }: { params: Promise<{ repoId: string }> }) {
  const { repoId } = await params;
  return <ProjectContextView repoId={repoId} />;
}
