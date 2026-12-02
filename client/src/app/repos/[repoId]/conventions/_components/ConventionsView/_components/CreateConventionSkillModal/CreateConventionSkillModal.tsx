/* CreateConventionSkillModal — turn accepted conventions into skill(s) (C8/C8b):
   mode One skill / One per category → server drafts → editable name, description,
   body (≈ tokens) → Create skill(s). Saving an existing name creates a new version. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, Modal } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import type { ConventionSkillMode } from "@devdigest/shared/contracts/conventions";
import { useConventionSkillDrafts, useCreateConventionSkills } from "@/lib/hooks/conventions";
import { useToast } from "@/lib/toast";
import { DraftFields } from "./_components/DraftFields";
import { DEFAULT_MODE, MODES } from "./constants";
import { canSubmit, currentDrafts, replaceDraft, toCreateBody, type DraftEdits } from "./helpers";
import { s } from "./styles";

export function CreateConventionSkillModal({
  repoId,
  repoName,
  acceptedCount,
  onClose,
  onCreated,
}: {
  repoId: string;
  repoName: string;
  acceptedCount: number;
  onClose: () => void;
  onCreated?: (skills: Skill[]) => void;
}) {
  const t = useTranslations("conventions");
  const toast = useToast();
  const [mode, setMode] = React.useState<ConventionSkillMode>(DEFAULT_MODE);
  const [edits, setEdits] = React.useState<DraftEdits>({});
  const draftsQuery = useConventionSkillDrafts(repoId, mode, true);
  const create = useCreateConventionSkills(repoId);

  const drafts = currentDrafts(mode, edits, draftsQuery.data);
  const ready = !draftsQuery.isLoading && !draftsQuery.isError && drafts.length > 0;

  const submit = () =>
    create.mutate(toCreateBody(drafts), {
      onSuccess: (skills) => {
        toast.success(t("modal.created", { count: skills.length, names: skills.map((sk) => sk.name).join(", ") }));
        onCreated?.(skills);
        onClose();
      },
    });

  return (
    <Modal
      width={780}
      title={t("modal.title")}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <Button kind="secondary" onClick={onClose}>
            {t("modal.cancel")}
          </Button>
          <Button
            kind="primary"
            icon="Check"
            onClick={submit}
            disabled={!ready || !canSubmit(drafts)}
            loading={create.isPending}
          >
            {create.isPending ? t("modal.saving") : t("modal.submit", { count: Math.max(1, drafts.length) })}
          </Button>
        </div>
      }
    >
      <div style={s.body}>
        <div role="note" style={s.banner}>
          <Icon.Info size={15} style={s.bannerIcon} />
          <span>{t("modal.banner", { count: acceptedCount, repo: repoName })}</span>
        </div>

        <fieldset style={s.modes}>
          <legend style={s.legend}>{t("modal.mode")}</legend>
          {MODES.map((m) => (
            <label key={m.value} style={s.mode(mode === m.value)}>
              <input
                type="radio"
                name="convention-skill-mode"
                value={m.value}
                checked={mode === m.value}
                onChange={() => setMode(m.value)}
                style={s.radio}
              />
              {t(`modal.${m.labelKey}`)}
            </label>
          ))}
        </fieldset>

        {draftsQuery.isLoading && <div style={s.note}>{t("modal.loading")}</div>}
        {draftsQuery.isError && (
          <div role="alert" style={s.error}>
            {t("modal.draftsFailed", { reason: draftsQuery.error.message })}
          </div>
        )}
        {ready &&
          drafts.map((d, i) => (
            <DraftFields
              key={`${mode}-${i}`}
              value={d}
              heading={drafts.length > 1 ? t("modal.draftHeading", { index: i + 1, total: drafts.length }) : undefined}
              onChange={(next) => setEdits((prev) => ({ ...prev, [mode]: replaceDraft(drafts, i, next) }))}
            />
          ))}
      </div>
    </Modal>
  );
}
