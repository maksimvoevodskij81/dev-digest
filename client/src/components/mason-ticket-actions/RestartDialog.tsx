"use client";

import { useTranslations } from "next-intl";
import { ConfirmDeleteModal } from "@/components/confirm-modal";
import { focusOnMount } from "@/components/mason-decision";
import { useMasonTicketAction } from "@/lib/hooks/mason";

/** The question before "Start over": it costs money and the work so far leaves the board. */
export function RestartDialog({ ticketKey, onClose, onDone }: { ticketKey: string; onClose: () => void; onDone: () => void }) {
  const t = useTranslations("masonCommon.ticketActions");
  const action = useMasonTicketAction(() => {
    onClose();
    onDone();
  });
  return (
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
      onCancel={onClose}
    />
  );
}
