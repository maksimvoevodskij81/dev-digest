"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import { focusOnMount } from "./helpers";
import { s } from "./styles";

/** The ready text for a colleague. Nothing is sent from here: the owner copies it into Teams. */
export function ReviewMessageModal({ text, onClose }: { text: string; onClose: () => void }) {
  const t = useTranslations("masonCommon.prDecision");
  const [copied, setCopied] = useState<boolean | null>(null);
  return createPortal(
    <div onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <Modal
        width={520}
        title={t("messageTitle")}
        subtitle={t("messageHint")}
        onClose={onClose}
        footer={
          <div style={{ ...s.row, justifyContent: "flex-end" }}>
            <Button onClick={onClose}>{t("close")}</Button>
            <Button
              kind="primary"
              icon={copied ? "Check" : "Copy"}
              onClick={async () => setCopied(await navigator.clipboard.writeText(text).then(() => true, () => false))}
            >
              {t(copied ? "copied" : "copy")}
            </Button>
          </div>
        }
      >
        <div style={{ ...s.bar, padding: 24 }}>
          {/* a field, so the text can be taken by hand where the browser blocks the clipboard */}
          <textarea ref={focusOnMount} readOnly aria-label={t("messageTitle")} rows={3} style={s.field} value={text} onFocus={(e) => e.target.select()} />
          <div role="status" style={s.note}>{copied === null ? "" : t(copied ? "copied" : "copyFailed")}</div>
        </div>
      </Modal>
    </div>,
    document.body,
  );
}
