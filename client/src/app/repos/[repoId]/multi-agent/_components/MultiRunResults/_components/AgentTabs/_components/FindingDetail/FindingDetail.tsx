"use client";

import { useTranslations } from "next-intl";
import { Button, ConfidenceNum, Markdown, SeverityBadge } from "@devdigest/ui";
import type { AttributedFinding } from "@devdigest/shared/contracts/multi-agent";
import { useFindingAction } from "@/lib/hooks/reviews";
import { TurnIntoEvalButton } from "@/components/turn-into-eval-button";

export function FindingDetail({ item, prId }: { item: AttributedFinding; prId: string }) {
  const t = useTranslations("multiAgentFindings.detail");
  const tState = useTranslations("multiAgentFindings.state");
  const action = useFindingAction();
  const f = item.finding;
  const state = f.accepted_at ? "accepted" : f.dismissed_at ? "dismissed" : null;

  return (
    <section aria-label={f.title} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h3 style={{ margin: 0, fontSize: 15 }}>{f.title}</h3>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 12 }}>
        <SeverityBadge severity={f.severity} />
        <span>{f.category}</span>
        {state && <strong>{tState(state)}</strong>}
        <ConfidenceNum value={f.confidence} />
        <span className="mono">
          {f.file} · {t("lines", { start: f.start_line, end: f.end_line })}
        </span>
      </div>
      <Markdown>{f.rationale}</Markdown>
      <h4 style={{ margin: 0, fontSize: 13 }}>{t("suggestion")}</h4>
      {f.suggestion ? <Markdown>{f.suggestion}</Markdown> : <span>{t("noSuggestion")}</span>}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <Button
          size="sm"
          disabled={action.isPending}
          aria-pressed={state === "accepted"}
          onClick={() => action.mutate({ findingId: f.id, action: "accept", prId })}
        >
          {t("accept")}
        </Button>
        <Button
          kind="ghost"
          size="sm"
          disabled={action.isPending}
          aria-pressed={state === "dismissed"}
          onClick={() => action.mutate({ findingId: f.id, action: "dismiss", prId })}
        >
          {t("dismiss")}
        </Button>
        <TurnIntoEvalButton f={f} pending={action.isPending} />
        {/* NC-5: hook for the later Memory feature, stores nothing. */}
        <Button kind="ghost" size="sm" disabled title={t("learnHint")}>
          {t("learn")}
        </Button>
        <span style={{ fontSize: 11, opacity: 0.7 }}>{t("learnHint")}</span>
      </div>
    </section>
  );
}
