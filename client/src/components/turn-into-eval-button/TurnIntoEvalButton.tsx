/* TurnIntoEvalButton - "Turn into eval case" action of the FindingCard (design 01).
   Disabled with a hint until the finding is accepted or dismissed. On click it loads the
   server preview: an existing case opens in edit mode, otherwise the Case Editor opens
   from the draft. The draft hook runs only after the click, so a closed button costs no
   request. The owner agent comes from the server response (FindingRecord has no agent id).
   The editor is portalled to <body>: a decided FindingCard is muted with opacity 0.6, and an
   opacity < 1 ancestor makes a stacking context, so an inline fixed modal rendered translucent
   and under the sticky PR header. */
"use client";

import React from "react";
import { createPortal } from "react-dom";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { useEvalDraft, type EvalDraftOwner } from "../../lib/hooks/eval";
import { isExternal } from "../../lib/external-findings";
import { EvalCaseEditor } from "../eval-case-editor";
import { sourceHrefFor } from "./helpers";
import { OwnerPicker } from "./_components/OwnerPicker";

function EvalFlow({
  findingId,
  owner,
  onClose,
}: {
  findingId: string;
  owner?: EvalDraftOwner;
  onClose: () => void;
}) {
  const t = useTranslations("eval");
  const params = useParams<{ repoId?: string }>();
  const repoId = params?.repoId;
  const q = useEvalDraft(findingId, true, owner);

  const existing = q.data?.existing_case ?? null;
  const draft = q.data?.draft ?? null;

  if (existing) {
    return createPortal(
      <EvalCaseEditor
        owner={{ kind: existing.owner_kind, id: existing.owner_id }}
        caseId={existing.id}
        sourceHref={sourceHrefFor(repoId, existing.source.pr_number)}
        onClose={onClose}
      />,
      document.body,
    );
  }
  if (draft) {
    return createPortal(
      <EvalCaseEditor
        owner={{ kind: draft.owner_kind, id: draft.owner_id }}
        draft={draft}
        sourceHref={sourceHrefFor(repoId, draft.source.pr_number)}
        onRegenerate={() => q.refetch()}
        onClose={onClose}
      />,
      document.body,
    );
  }
  if (q.isError) {
    return (
      <div role="alert" style={{ fontSize: 12, marginTop: 6 }}>
        {(q.error as Error).message}
      </div>
    );
  }
  return (
    <div role="status" style={{ fontSize: 12, marginTop: 6 }}>
      {t("evalsTab.loadingCases")}
    </div>
  );
}

export function TurnIntoEvalButton({ f, pending }: { f: FindingRecord; pending?: boolean }) {
  const t = useTranslations("eval");
  const [open, setOpen] = React.useState(false);
  const [owner, setOwner] = React.useState<EvalDraftOwner | undefined>(undefined);
  const external = isExternal(f);
  const decided = !!f.accepted_at || !!f.dismissed_at;
  const hintId = `eval-hint-${f.id}`;
  const hint = t("finding.acceptOrDismissFirst");

  return (
    <>
      <Button
        kind="ghost"
        size="sm"
        icon="FlaskConical"
        disabled={pending || !decided}
        title={decided ? undefined : hint}
        aria-describedby={decided ? undefined : hintId}
        onClick={() => {
          setOwner(undefined);
          setOpen(true);
        }}
      >
        {t("finding.turnInto")}
      </Button>
      {!decided && (
        <span id={hintId} style={{ fontSize: 11, opacity: 0.7 }}>
          {hint}
        </span>
      )}
      {open && external && !owner && <OwnerPicker findingId={f.id} onPick={setOwner} />}
      {open && (!external || owner) && (
        <EvalFlow findingId={f.id} owner={owner} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
