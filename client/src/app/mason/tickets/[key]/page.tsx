/* Route: /mason/tickets/:key. Thin entry; the view is colocated. */
"use client";

import { useParams } from "next/navigation";
import { MasonTicketView } from "./_components/MasonTicketView";

export default function MasonTicketPage() {
  const { key } = useParams<{ key: string }>();
  return <MasonTicketView ticketKey={key} />;
}
