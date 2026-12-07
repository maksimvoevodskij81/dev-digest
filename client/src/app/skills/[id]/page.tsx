/* Route: /skills/:id (Skill detail). Thin route entry — reads the id and renders
   the editor view (tabs Config · Preview · Versioning, state in ?tab=). */
"use client";

import { useParams } from "next/navigation";
import { SkillEditor } from "./_components/SkillEditor";

export default function SkillDetailPage() {
  const { id } = useParams<{ id: string }>();
  return <SkillEditor id={id} />;
}
