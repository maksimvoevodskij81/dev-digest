/* AddToSkillButton - "Add to skill" action of a finding card (any source).
   Click opens a modal: the server draft text (editable), a skill select, Save / Cancel.
   Nothing is written until Save; Save sends one PUT /skills/:id with the new body and
   `from_finding`. The modal is portalled to <body> because a decided FindingCard is muted
   (opacity < 1 traps a fixed child in a stacking context, client/INSIGHTS.md). The text is
   plain text in a textarea, never rendered as markdown. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { AddToSkillModal } from "./_components/AddToSkillModal";

export function AddToSkillButton({ findingId, pending }: { findingId: string; pending?: boolean }) {
  const t = useTranslations("externalFindings.addToSkill");
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button kind="ghost" size="sm" icon="Plus" disabled={pending} onClick={() => setOpen(true)}>
        {t("button")}
      </Button>
      {open && <AddToSkillModal findingId={findingId} onClose={() => setOpen(false)} />}
    </>
  );
}
