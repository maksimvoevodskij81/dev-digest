"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { RestartDialog } from "./RestartDialog";

export function RestartButton({ ticketKey, onDone }: { ticketKey: string; onDone: () => void }) {
  const t = useTranslations("masonCommon.ticketActions");
  const [asking, setAsking] = React.useState(false);
  return (
    <>
      <Button size="sm" kind="ghost" icon="RefreshCw" aria-label={t("restartLabel", { key: ticketKey })} onClick={() => setAsking(true)}>
        {t("restart")}
      </Button>
      {asking && <RestartDialog ticketKey={ticketKey} onClose={() => setAsking(false)} onDone={onDone} />}
    </>
  );
}
