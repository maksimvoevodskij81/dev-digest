import { SkillsListView } from "./_components/SkillsListView";

/* Route: /skills (Skills Lab list). Thin route entry — the view, its card,
   side panel and modals are colocated under _components/SkillsListView. */
export default function SkillsPage() {
  return <SkillsListView />;
}
