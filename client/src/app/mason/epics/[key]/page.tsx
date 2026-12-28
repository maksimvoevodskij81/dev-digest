/* Route: /mason/epics/:key (read-only Epic board). Thin entry; the view is colocated. */
"use client";

import { useParams } from "next/navigation";
import { EpicBoardView } from "./_components/EpicBoardView";

export default function MasonEpicPage() {
  const { key } = useParams<{ key: string }>();
  return <EpicBoardView epicKey={key} />;
}
