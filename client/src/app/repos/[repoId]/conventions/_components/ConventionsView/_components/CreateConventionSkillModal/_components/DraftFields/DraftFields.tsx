/* DraftFields — compact editor for one convention skill draft: name (mono),
   description, markdown body with a live ≈ token estimate. Controlled.
   (SkillFormFields is not reused: it adds a type picker, and these skills are always `convention`.) */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { FormField, TextInput } from "@devdigest/ui";
import { estimateTokens } from "@/lib/tokens";
import { isNameValid, type EditableDraft } from "../../helpers";
import { s } from "./styles";

export function DraftFields({
  value,
  onChange,
  heading,
}: {
  value: EditableDraft;
  onChange: (next: EditableDraft) => void;
  heading?: string;
}) {
  const t = useTranslations("conventions");
  const set = <K extends keyof EditableDraft>(k: K, v: EditableDraft[K]) => onChange({ ...value, [k]: v });
  const nameError = value.name.trim() !== "" && !isNameValid(value.name);

  return (
    <section style={s.section} aria-label={heading}>
      {heading && <div style={s.heading}>{heading}</div>}
      <FormField
        label={t("modal.name")}
        required
        hint={nameError ? <span style={s.error}>{t("modal.nameError")}</span> : undefined}
      >
        <TextInput value={value.name} onChange={(v) => set("name", v)} aria-label={t("modal.name")} mono />
      </FormField>
      <FormField label={t("modal.description")}>
        <TextInput
          value={value.description}
          onChange={(v) => set("description", v)}
          aria-label={t("modal.description")}
        />
      </FormField>
      <FormField
        label={t("modal.body")}
        required
        right={<span style={s.tokens}>{t("modal.tokens", { count: estimateTokens(value.body) })}</span>}
      >
        {/* Native textarea: the kit Textarea takes no aria-label. */}
        <textarea
          className="mono"
          value={value.body}
          onChange={(e) => set("body", e.target.value)}
          rows={12}
          aria-label={t("modal.body")}
          style={s.body}
        />
      </FormField>
    </section>
  );
}
