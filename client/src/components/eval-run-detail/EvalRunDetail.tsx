/* Run detail drawer (AC-43). Loads the run (polled while queued/running) and renders the view. */
"use client";

import { useTranslations } from "next-intl";
import { Drawer } from "@devdigest/ui";
import { useEvalRun } from "@/lib/hooks";
import { EvalRunDetailView } from "./EvalRunDetailView";

export function EvalRunDetail({ runId, onClose }: { runId: string; onClose: () => void }) {
  const t = useTranslations("eval");
  const q = useEvalRun(runId);
  return (
    <Drawer title={t("runs.detail.title")} subtitle={q.data?.owner_name} onClose={onClose}>
      {q.data ? <EvalRunDetailView run={q.data} /> : <div aria-live="polite">{t("dashboard.loading")}</div>}
    </Drawer>
  );
}
