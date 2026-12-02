/* SkillFormFields — the skill form (name, description, type, body + live token
   estimate). Controlled; shared by create, import preview and the detail Config tab. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { FormField, SelectInput, Textarea, TextInput } from "@devdigest/ui";
import type { SkillType } from "@devdigest/shared";
import { estimateTokens } from "../../lib/tokens";
import { SKILL_TYPES } from "../skill-type-pill";
import { draftErrors, type SkillDraft } from "./helpers";
import { s } from "./styles";

export function SkillFormFields({
  value,
  onChange,
  bodyRows = 12,
}: {
  value: SkillDraft;
  onChange: (next: SkillDraft) => void;
  bodyRows?: number;
}) {
  const t = useTranslations("skills");
  const set = <K extends keyof SkillDraft>(k: K, v: SkillDraft[K]) => onChange({ ...value, [k]: v });
  const errors = draftErrors(value);
  // Only nag about the name format once something was typed.
  const nameError = errors.name === "nameError" ? t("form.nameError") : undefined;
  const typeOptions = SKILL_TYPES.map((v) => ({ value: v, label: t(`listItem.type.${v}`) }));

  return (
    <>
      <FormField label={t("form.name")} required hint={nameError && <span style={s.error}>{nameError}</span>}>
        <TextInput
          value={value.name}
          onChange={(v) => set("name", v)}
          placeholder={t("form.namePlaceholder")}
          aria-label={t("form.name")}
          mono
        />
      </FormField>
      <FormField label={t("form.description")} hint={t("form.descriptionHint")}>
        <TextInput
          value={value.description}
          onChange={(v) => set("description", v)}
          placeholder={t("form.descriptionPlaceholder")}
          aria-label={t("form.description")}
        />
      </FormField>
      <FormField label={t("form.type")}>
        <SelectInput value={value.type} onChange={(v) => set("type", v as SkillType)} options={typeOptions} mono={false} />
      </FormField>
      <FormField
        label={t("form.body")}
        required
        right={<span style={s.tokens}>{t("form.tokens", { count: estimateTokens(value.body) })}</span>}
        hint={errors.body === "bodyTooLong" ? <span style={s.error}>{t("form.bodyTooLong")}</span> : undefined}
      >
        <Textarea
          value={value.body}
          onChange={(v) => set("body", v)}
          rows={bodyRows}
          placeholder={t("form.bodyPlaceholder")}
          mono
        />
      </FormField>
    </>
  );
}
