"use client";

import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";

export interface MasonRefreshBarProps {
  onRefresh: () => void;
  isFetching: boolean;
  /** ms epoch from React Query; 0 / undefined before the first load. */
  dataUpdatedAt?: number;
}

export function MasonRefreshBar({ onRefresh, isFetching, dataUpdatedAt }: MasonRefreshBarProps) {
  const t = useTranslations("masonCommon");
  const time = dataUpdatedAt ? new Date(dataUpdatedAt).toLocaleTimeString() : null;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <Button
        kind="secondary"
        size="sm"
        icon="RefreshCw"
        onClick={onRefresh}
        disabled={isFetching}
        aria-busy={isFetching}
      >
        {t("refresh")}
      </Button>
      <span style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
        {time ? t("updated", { time }) : t("notUpdated")}
      </span>
    </div>
  );
}
