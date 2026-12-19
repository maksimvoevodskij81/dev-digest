"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, FormField, SearchableSelect, Textarea, Icon } from "@devdigest/ui";
import { WORK_MODEL_DEFAULTS, PERSONAL_MODEL_DEFAULTS } from "@devdigest/shared";
import { useSettings, useUpdateSettings } from "../../../../../../../lib/hooks";
import { useProviderModels } from "../../../../../../../lib/hooks/agents";
import { toModelOptions } from "../../../../../../../lib/model-label";
import { SectionTitle } from "../SectionTitle";
import { parseOwners } from "./helpers";
import { s } from "./styles";

type ModelKey = "review" | "cheap";

/**
 * Settings -> Work Profile. Owners (one per line) whose repos use the work token
 * and Anthropic-only routing, plus the two Claude models used when a run is
 * remapped. Model lists come from Anthropic only (a work run never reaches other providers).
 */
export function SettingsWorkProfile() {
  const t = useTranslations("settings");
  const { data: settings } = useSettings();
  const update = useUpdateSettings();
  const { data: models } = useProviderModels("anthropic");
  const { data: orModels } = useProviderModels("openrouter");

  const savedOwners = ((settings?.work_owners ?? []) as string[]).join("\n");
  const [text, setText] = React.useState<string | null>(null);
  const value = text ?? savedOwners;
  const parsed = parseOwners(value);
  const [saved, setSaved] = React.useState(false);

  const workModels = { ...WORK_MODEL_DEFAULTS, ...(settings?.work_models ?? {}) };
  const baseOptions = toModelOptions(models);
  const personalModels = { ...PERSONAL_MODEL_DEFAULTS, ...(settings?.personal_models ?? {}) };
  const personalBase = toModelOptions(orModels);

  const save = () => {
    if (parsed.error) return;
    setSaved(false);
    update.mutate({ work_owners: parsed.owners }, { onSuccess: () => { setText(null); setSaved(true); } });
  };

  const setModel = (key: ModelKey, model: string) =>
    update.mutate({ work_models: { ...workModels, [key]: model } });

  const setPersonalModel = (key: ModelKey, model: string) =>
    update.mutate({ personal_models: { ...personalModels, [key]: model } });

  const personalPickers: { key: ModelKey; label: string; hint: string }[] = [
    { key: "review", label: t("workProfile.personalReviewModel"), hint: t("workProfile.personalReviewModelHint") },
    { key: "cheap", label: t("workProfile.personalCheapModel"), hint: t("workProfile.personalCheapModelHint") },
  ];

  const pickers: { key: ModelKey; label: string; hint: string }[] = [
    { key: "review", label: t("workProfile.reviewModel"), hint: t("workProfile.reviewModelHint") },
    { key: "cheap", label: t("workProfile.cheapModel"), hint: t("workProfile.cheapModelHint") },
  ];

  return (
    <div style={s.wrap}>
      <SectionTitle title={t("workProfile.title")} body={t("workProfile.body")} />

      <div style={s.row}>
        <FormField label={t("workProfile.ownersLabel")} hint={t("workProfile.ownersHint")}>
          <Textarea
            value={value}
            onChange={(v) => {
              setText(v);
              setSaved(false);
            }}
            placeholder={t("workProfile.ownersPlaceholder")}
            rows={5}
            mono
          />
        </FormField>
        {parsed.error === "tooLong" && (
          <div role="alert" style={s.error}>
            {t("workProfile.errorTooLong", { owner: parsed.offender ?? "" })}
          </div>
        )}
        {parsed.error === "tooMany" && (
          <div role="alert" style={s.error}>
            {t("workProfile.errorTooMany")}
          </div>
        )}
        <div style={s.actions}>
          <Button kind="primary" onClick={save} disabled={!!parsed.error} loading={update.isPending}>
            {t("workProfile.save")}
          </Button>
          {saved && <span style={s.saved}>{t("workProfile.saved")}</span>}
        </div>
      </div>

      {pickers.map((p) => {
        const current = workModels[p.key];
        const options = baseOptions.some((o) => (typeof o === "string" ? o : o.value) === current)
          ? baseOptions
          : [current, ...baseOptions];
        return (
          <div key={p.key} style={s.row}>
            <FormField label={p.label} hint={p.hint}>
              <SearchableSelect
                value={current}
                onChange={(m) => setModel(p.key, m)}
                options={options}
                placeholder={t("models.search")}
              />
            </FormField>
          </div>
        );
      })}

      <h3 style={s.groupTitle}>{t("workProfile.personalTitle")}</h3>
      <div style={s.groupNote}>{t("workProfile.personalNote")}</div>
      {personalPickers.map((p) => {
        const current = personalModels[p.key];
        const options = personalBase.some((o) => (typeof o === "string" ? o : o.value) === current)
          ? personalBase
          : [current, ...personalBase];
        return (
          <div key={p.key} style={s.row}>
            <FormField label={p.label} hint={p.hint}>
              <SearchableSelect
                value={current}
                onChange={(m) => setPersonalModel(p.key, m)}
                options={options}
                placeholder={t("models.search")}
              />
            </FormField>
          </div>
        );
      })}

      <div style={s.note}>
        <Icon.Info size={15} style={s.noteIcon} />
        <span>{t("workProfile.emptyNote")}</span>
      </div>
    </div>
  );
}
