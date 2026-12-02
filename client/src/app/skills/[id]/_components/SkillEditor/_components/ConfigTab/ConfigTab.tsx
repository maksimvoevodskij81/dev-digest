/* ConfigTab — edit a skill (same form as create) + Enabled toggle. Saving a
   changed body creates a new version; metadata-only saves keep it. The parent
   keys this component on id+version, so the form resets after save/restore. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Toggle } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useUpdateSkill } from "../../../../../../../lib/hooks/skills";
import { useToast } from "../../../../../../../lib/toast";
import { SkillFormFields, isDraftValid, toDraft, type SkillDraft } from "../../../../../../../components/skill-form";
import { buildPatch } from "./helpers";
import { s } from "./styles";

export function ConfigTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills");
  const toast = useToast();
  const update = useUpdateSkill();
  const [draft, setDraft] = React.useState<SkillDraft>(() => toDraft(skill));
  const [enabled, setEnabled] = React.useState(skill.enabled);

  const patch = buildPatch(skill, draft, enabled);
  const dirty = Object.keys(patch).length > 0;
  const bodyChanged = patch.body !== undefined;

  const save = () =>
    update.mutate(
      { id: skill.id, patch },
      { onSuccess: (saved) => toast.success(t("config.saved", { version: saved.version })) },
    );

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("config.title")}</h2>
        <label style={s.enabledLabel} title={t("config.enabledHint")}>
          {t("config.enabled")}
          <Toggle on={enabled} onChange={setEnabled} size={16} />
        </label>
      </div>
      <SkillFormFields value={draft} onChange={setDraft} bodyRows={16} />
      <div style={s.actions}>
        <Button
          kind="primary"
          icon="Check"
          onClick={save}
          disabled={!dirty || !isDraftValid(draft)}
          loading={update.isPending}
        >
          {update.isPending ? t("config.saving") : t("config.save")}
        </Button>
        <span style={s.note}>
          {bodyChanged
            ? t("config.newVersionNote", { version: skill.version + 1 })
            : !dirty
              ? t("config.noChanges")
              : null}
        </span>
      </div>
    </div>
  );
}
