"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { ConfirmDeleteModal } from "@/components/confirm-modal";
import { focusOnMount } from "@/components/mason-decision";
import { useMasonTicketAction } from "@/lib/hooks/mason";

/** "Start over". It costs money and the work so far leaves the board, so it asks first. */
export function RestartButton({ ticketKey, onDone }: { ticketKey: string; onDone: () => void }) {
  const t = useTranslations("masonCommon.ticketActions");
  const [asking, setAsking] = React.useState(false);
  const action = useMasonTicketAction(() => {
    setAsking(false);
    onDone();
  });
  const close = () => {
    setAsking(false);
    action.reset();
  };
  return (
    <>
      <Button size="sm" kind="ghost" icon="RefreshCw" aria-label={t("restartLabel", { key: ticketKey })} onClick={() => setAsking(true)}>
        {t("restart")}
      </Button>
      {asking && (
        <ConfirmDeleteModal
          tone="primary"
          title={t("restartTitle", { key: ticketKey })}
          body={
            <>
              {/* the focus must be inside: Esc is heard there */}
              <p tabIndex={-1} ref={focusOnMount} style={{ margin: 0, outline: "none" }}>{t("restartBody")}</p>
              {action.isError && <p role="alert" style={{ margin: "10px 0 0", color: "var(--crit)" }}>{t("failed", { message: action.error.message })}</p>}
            </>
          }
          confirmLabel={t("restartConfirm")}
          cancelLabel={t("cancel")}
          pending={action.isPending}
          onConfirm={() => action.mutate({ key: ticketKey, action: "restart" })}
          onCancel={close}
        />
      )}
    </>
  );
}
