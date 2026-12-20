/* AddToSkillButton - "Add to skill" action of a finding card (any source).
   Click opens a modal: the server draft text (editable), a skill select, Save / Cancel.
   Nothing is written until Save; Save sends one PUT /skills/:id with the new body and
   `from_finding`. The modal is portalled to <body> because a decided FindingCard is muted
   (opacity < 1 traps a fixed child in a stacking context, client/INSIGHTS.md). The text is
   plain text in a textarea, never rendered as markdown. */
"use client";

import React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import { useFindingSkillDraft } from "../../lib/hooks/external-findings";
import { useSkill, useSkills, useUpdateSkill } from "../../lib/hooks/skills";
import { appendToBody } from "./helpers";

const fieldStyle: React.CSSProperties = {
  width: "100%",
  padding: "8px 10px",
  borderRadius: 7,
  border: "1px solid var(--border-strong)",
  background: "var(--bg-elevated)",
  color: "var(--text-primary)",
  fontSize: 13,
};
const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 13,
  fontWeight: 600,
  marginBottom: 6,
};

function AddToSkillModal({ findingId, onClose }: { findingId: string; onClose: () => void }) {
  const t = useTranslations("externalFindings.addToSkill");
  const draft = useFindingSkillDraft(findingId, true);
  const skills = useSkills();
  const update = useUpdateSkill();
  const [skillId, setSkillId] = React.useState<string | null>(null);
  const [edited, setEdited] = React.useState<string | null>(null);

  const list = skills.data ?? [];
  const selectedId = skillId ?? list[0]?.id ?? null;
  const skill = useSkill(selectedId);
  const text = edited ?? draft.data?.text ?? "";
  const noSkills = skills.isSuccess && list.length === 0;
  const canSave = !!selectedId && !!skill.data && text.trim().length > 0 && !update.isPending;

  const save = () => {
    if (!selectedId || !skill.data) return;
    update.mutate(
      {
        id: selectedId,
        patch: {
          body: appendToBody(skill.data.body, text),
          from_finding: { finding_id: findingId },
        },
      },
      { onSuccess: onClose },
    );
  };

  const error = (update.error ?? draft.error) as Error | null;

  return createPortal(
    <Modal
      width={560}
      title={t("title")}
      onClose={onClose}
      footer={
        <>
          <Button kind="ghost" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button kind="primary" disabled={!canSave} onClick={save}>
            {update.isPending ? t("saving") : t("save")}
          </Button>
        </>
      }
    >
      {noSkills ? (
        <div>
          <p style={{ fontSize: 13 }}>{t("createSkillFirst")}</p>
          <Link href="/skills">{t("createSkillLink")}</Link>
        </div>
      ) : (
        <>
          <div style={{ marginBottom: 16 }}>
            <label htmlFor={`add-skill-select-${findingId}`} style={labelStyle}>
              {t("skillLabel")}
            </label>
            <select
              id={`add-skill-select-${findingId}`}
              value={selectedId ?? ""}
              onChange={(e) => setSkillId(e.target.value)}
              style={fieldStyle}
            >
              {list.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <label htmlFor={`add-skill-text-${findingId}`} style={labelStyle}>
            {t("draftLabel")}
          </label>
          {draft.isLoading ? (
            <div role="status" style={{ fontSize: 12 }}>
              {t("loadingDraft")}
            </div>
          ) : (
            <textarea
              id={`add-skill-text-${findingId}`}
              value={text}
              rows={8}
              onChange={(e) => setEdited(e.target.value)}
              style={{ ...fieldStyle, resize: "vertical" }}
            />
          )}
        </>
      )}
      {error && (
        <div role="alert" style={{ fontSize: 12, marginTop: 10, color: "var(--crit)" }}>
          {draft.isError && !update.isError ? t("draftError") : error.message}
        </div>
      )}
    </Modal>,
    document.body,
  );
}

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
