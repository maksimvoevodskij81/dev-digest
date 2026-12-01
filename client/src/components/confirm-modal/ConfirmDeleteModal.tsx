/* ConfirmDeleteModal — shared confirmation dialog (delete, restore, …) built on
   the kit Modal. All texts come from the caller (already translated). Clicks
   inside never bubble to a clickable parent (e.g. a card). */
"use client";

import React from "react";
import { Button, Modal } from "@devdigest/ui";
import { s } from "./styles";

export interface ConfirmDeleteModalProps {
  title: string;
  body: React.ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  /** Label shown on the confirm button while `pending`. Defaults to `confirmLabel`. */
  pendingLabel?: string;
  pending?: boolean;
  /** `danger` for destructive actions (default), `primary` for safe ones like restore. */
  tone?: "danger" | "primary";
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDeleteModal({
  title,
  body,
  confirmLabel,
  cancelLabel,
  pendingLabel,
  pending = false,
  tone = "danger",
  onConfirm,
  onCancel,
}: ConfirmDeleteModalProps) {
  const close = pending ? undefined : onCancel;
  return (
    <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === "Escape" && close?.()}>
      <Modal
        width={440}
        title={title}
        onClose={close}
        footer={
          <div style={s.footer}>
            <Button kind="secondary" onClick={onCancel} disabled={pending}>
              {cancelLabel}
            </Button>
            <Button kind={tone} icon={tone === "danger" ? "Trash" : "Check"} onClick={onConfirm} loading={pending}>
              {pending ? (pendingLabel ?? confirmLabel) : confirmLabel}
            </Button>
          </div>
        }
      >
        <div style={s.body}>{body}</div>
      </Modal>
    </div>
  );
}
