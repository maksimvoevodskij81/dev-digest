"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import type { UseQueryResult } from "@tanstack/react-query";
import type { AgentPerf } from "@devdigest/shared";
import { periodRange, type Period } from "./helpers";

/** Invalid range, loading and error states for both screens. Data renders only when the current
 *  request succeeded: never old numbers (AC-10), never zeros. */
export function PerfGate({
  period,
  query,
  children,
}: {
  period: Period;
  query: UseQueryResult<AgentPerf>;
  children: (data: AgentPerf) => React.ReactNode;
}) {
  const t = useTranslations("agentPerformance");
  if (periodRange(period, new Date()) === null) return <p role="alert" style={{ margin: 0 }}>{t("period.invalid")}</p>;
  if (query.isError) return <ErrorState title={t("loadError")} onRetry={() => query.refetch()} />;
  if (!query.data) {
    return (
      <div aria-label={t("loading")} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <Skeleton height={80} />
        <Skeleton height={200} />
      </div>
    );
  }
  return <>{children(query.data)}</>;
}
