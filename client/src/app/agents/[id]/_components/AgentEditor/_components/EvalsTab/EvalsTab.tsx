/* EvalsTab - agent editor Evals tab (design 05): the shared eval cases panel for this agent
   plus a link to the agent's full dashboard. */
"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { Agent } from "@devdigest/shared";
import { EvalCasesPanel } from "@/components/eval-cases-panel";

const linkStyle = { display: "inline-block", marginBottom: 12, fontSize: 13 } as const;

export function EvalsTab({ agent }: { agent: Agent }) {
  const t = useTranslations("agents");
  return (
    <div>
      <Link href={`/evals/agents/${agent.id}`} style={linkStyle}>
        {t("editor.evals.viewDashboard")}
      </Link>
      <EvalCasesPanel owner={{ kind: "agent", id: agent.id, name: agent.name }} />
    </div>
  );
}
