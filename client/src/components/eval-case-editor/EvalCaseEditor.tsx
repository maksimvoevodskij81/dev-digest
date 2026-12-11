/* EvalCaseEditor — shared Case Editor modal (design 06). Modes: new (no caseId/draft),
   edit (caseId), from-finding (draft). The kit Modal ignores Esc and does not restore
   focus (client INSIGHTS 2026-12-02), so both are handled here. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Modal } from "@devdigest/ui";
import type { EvalCaseDraft, EvalCaseDetail } from "@devdigest/shared/contracts/eval-pipeline";
import { useEvalCase } from "../../lib/hooks/eval";
import { EMPTY_INIT, initFrom } from "./helpers";
import { CaseForm } from "./_components/CaseForm";

export interface EvalCaseEditorOwner {
  kind: "agent" | "skill";
  id: string;
  name?: string;
}

export interface EvalCaseEditorProps {
  owner: EvalCaseEditorOwner;
  /** Edit mode: the stored case to open. */
  caseId?: string;
  /** From-finding mode: the server preview (nothing stored yet). */
  draft?: EvalCaseDraft;
  /** Skill owners: the agent that hosts the skill; passed to every run start. */
  hostAgentId?: string;
  /** undefined: plain text; null: "source no longer available"; string: link to the PR. */
  sourceHref?: string | null;
  /** Stale preview (409): refetch the draft; the editor re-initialises from the new `draft`. */
  onRegenerate?: () => unknown;
  onSaved?: (c: EvalCaseDetail) => void;
  onClose: () => void;
}

export function EvalCaseEditor(props: EvalCaseEditorProps) {
  const { onClose, caseId, draft } = props;
  const t = useTranslations("eval");
  const opener = React.useRef<HTMLElement | null>(
    typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null,
  );
  const closeRef = React.useRef(onClose);
  closeRef.current = onClose;

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    const el = opener.current;
    return () => {
      document.removeEventListener("keydown", onKey);
      if (el && el.isConnected) el.focus();
    };
  }, []);

  const existing = useEvalCase(caseId);

  if (caseId && !existing.data) {
    return (
      <Modal title={t("caseEditor.newCase")} subtitle={props.owner.name} onClose={onClose}>
        <div role="status" style={{ padding: 24 }}>
          {existing.isError ? (existing.error as Error).message : t("evalsTab.loadingCases")}
        </div>
      </Modal>
    );
  }

  const stored = caseId ? existing.data : undefined;
  const src = stored ?? draft;
  // A new preview (other head / decision) resets the form.
  const key = `${stored?.id ?? "d"}:${draft?.source.head_sha ?? ""}:${draft?.source.decision ?? ""}`;
  return (
    <CaseForm
      key={key}
      owner={props.owner}
      caseId={caseId}
      draft={stored ? undefined : draft}
      init={src ? initFrom(src) : EMPTY_INIT}
      status={src?.status}
      source={src?.source}
      lastResult={stored?.last_result}
      sourceHref={props.sourceHref}
      hostAgentId={props.hostAgentId}
      onRegenerate={props.onRegenerate}
      onSaved={props.onSaved}
      onClose={onClose}
    />
  );
}
