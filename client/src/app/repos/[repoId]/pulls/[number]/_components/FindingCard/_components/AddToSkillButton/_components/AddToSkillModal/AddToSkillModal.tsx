/* AddToSkillModal - the editable draft + skill select of "Add to skill".
   Portalled to <body>: a decided FindingCard is muted (opacity < 1 traps a fixed child
   in a stacking context, client/INSIGHTS.md). The text is plain text, never markdown. */
"use client";

import React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import { useFindingSkillDraft } from "@/lib/hooks/external-findings";
import { useSkill, useSkills, useUpdateSkill } from "@/lib/hooks/skills";
import { appendToBody } from "../../helpers";
import { s } from "./styles";

export function AddToSkillModal({ findingId, onClose }: { findingId: string; onClose: () => void }) {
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
          <p style={s.hint}>{t("createSkillFirst")}</p>
          <Link href="/skills">{t("createSkillLink")}</Link>
        </div>
      ) : (
        <>
          <div style={s.fieldGroup}>
            <label htmlFor={`add-skill-select-${findingId}`} style={s.label}>
              {t("skillLabel")}
            </label>
            <select
              id={`add-skill-select-${findingId}`}
              value={selectedId ?? ""}
              onChange={(e) => setSkillId(e.target.value)}
              style={s.field}
            >
              {list.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <label htmlFor={`add-skill-text-${findingId}`} style={s.label}>
            {t("draftLabel")}
          </label>
          {draft.isLoading ? (
            <div role="status" style={s.status}>
              {t("loadingDraft")}
            </div>
          ) : (
            <textarea
              id={`add-skill-text-${findingId}`}
              value={text}
              rows={8}
              onChange={(e) => setEdited(e.target.value)}
              style={s.textarea}
            />
          )}
        </>
      )}
      {error && (
        <div role="alert" style={s.error}>
          {draft.isError && !update.isError ? t("draftError") : error.message}
        </div>
      )}
    </Modal>,
    document.body,
  );
}
