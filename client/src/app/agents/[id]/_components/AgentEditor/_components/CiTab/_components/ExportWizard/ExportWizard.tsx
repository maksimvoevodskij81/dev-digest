"use client";

import React from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Button, ExportWizardSteps, Modal } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { ConfirmDeleteModal } from "@/components/confirm-modal";
import { STEP_KEYS } from "./constants";
import { useExportWizard, type WizardOptions } from "./useExportWizard";
import { TargetStep } from "./_components/TargetStep";
import { PreviewStep } from "./_components/PreviewStep";
import { ConfigureStep } from "./_components/ConfigureStep";
import { InstallStep } from "./_components/InstallStep";
import { s } from "./styles";

/** `initialStep`: 0 Target, 1 Preview, 2 Configure, 3 Install. "Update" passes 1 and `installation`. */
export interface ExportWizardProps extends WizardOptions {
  agent: Agent;
  onClose: () => void;
}

export function ExportWizard({ agent, onClose, initialStep = 0, installation }: ExportWizardProps) {
  const t = useTranslations("ci.exportWizard");
  const tc = useTranslations("ci");
  const w = useExportWizard(agent.id, { initialStep, installation });
  const labels = STEP_KEYS.map((k) => t(`steps.${k}`));
  const last = w.step === 3;
  const rootRef = React.useRef<HTMLDivElement>(null);

  // The kit Modal has no focus handling: move focus in, make the page behind inert, give focus back on close.
  React.useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const behind = [...document.body.children].filter((e) => e !== rootRef.current && !e.hasAttribute("inert"));
    rootRef.current?.focus();
    behind.forEach((e) => e.setAttribute("inert", ""));
    return () => {
      behind.forEach((e) => e.removeAttribute("inert"));
      opener?.focus();
    };
  }, []);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || w.installing) return;
      if (w.pendingChange) w.cancelChange();
      else onClose();
    };
    // Capture: run before the confirm dialog's own Esc handler, while pendingChange is still set.
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  });

  const canContinue = w.step === 0 ? !!w.repo && agent.provider === "openrouter" : w.status === "ready";

  if (typeof document === "undefined") return null;
  return createPortal(
    <div ref={rootRef} tabIndex={-1} style={{ outline: "none" }}>
      <Modal
        width={760}
        title={t("title")}
        subtitle={t("subtitle", { agentName: agent.name })}
        onClose={w.installing ? undefined : onClose}
        footer={
          <div style={s.footer}>
            <Button kind="secondary" onClick={w.back} disabled={w.step === 0 || w.installing}>
              {t("back")}
            </Button>
            {last ? (
              <Button kind="primary" onClick={onClose} disabled={w.installing}>
                {tc("publishDialog.close")}
              </Button>
            ) : (
              <Button kind="primary" onClick={w.next} disabled={!canContinue}>
                {t("continue")}
              </Button>
            )}
          </div>
        }
      >
        <div style={{ padding: "16px 24px 0" }}>
          <ExportWizardSteps step={w.step} labels={labels} />
          <div style={s.stepText}>
            {t("stepLabel", { current: w.step + 1, total: STEP_KEYS.length, name: labels[w.step] })}
          </div>
        </div>
        {w.step === 0 && <TargetStep agent={agent} w={w} />}
        {w.step === 1 && <PreviewStep w={w} />}
        {w.step === 2 && <ConfigureStep w={w} />}
        {w.step === 3 && <InstallStep w={w} />}
        {w.pendingChange && (
          <ConfirmDeleteModal
            tone="primary"
            title={t("configure.overwriteTitle")}
            body={t("configure.overwriteBody")}
            confirmLabel={t("configure.overwriteConfirm")}
            cancelLabel={t("back")}
            onConfirm={w.confirmChange}
            onCancel={w.cancelChange}
          />
        )}
      </Modal>
    </div>,
    document.body,
  );
}
