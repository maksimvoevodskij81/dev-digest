/* SkillFormModal — "Create from scratch": the shared skill form in a Modal.
   Save creates v1 (source manual). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useCreateSkill } from "../../../../../../lib/hooks/skills";
import { useToast } from "../../../../../../lib/toast";
import {
  EMPTY_DRAFT,
  SkillFormFields,
  cleanDraft,
  isDraftValid,
  type SkillDraft,
} from "../../../../../../components/skill-form";
import { s } from "./styles";

export function SkillFormModal({ onClose, onCreated }: { onClose: () => void; onCreated?: (skill: Skill) => void }) {
  const t = useTranslations("skills");
  const toast = useToast();
  const create = useCreateSkill();
  const [draft, setDraft] = React.useState<SkillDraft>(EMPTY_DRAFT);
  const valid = isDraftValid(draft);

  const save = () =>
    create.mutate(
      { ...cleanDraft(draft), source: "manual" },
      {
        onSuccess: (skill) => {
          toast.success(t("form.created", { name: skill.name }));
          onCreated?.(skill);
          onClose();
        },
      },
    );

  return (
    <Modal
      width={720}
      title={t("form.createTitle")}
      subtitle={t("form.createSubtitle")}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <Button kind="secondary" onClick={onClose}>
            {t("form.cancel")}
          </Button>
          <Button kind="primary" icon="Check" onClick={save} disabled={!valid} loading={create.isPending}>
            {create.isPending ? t("form.creating") : t("form.create")}
          </Button>
        </div>
      }
    >
      <div style={s.body}>
        <SkillFormFields value={draft} onChange={setDraft} />
      </div>
    </Modal>
  );
}
