"use client";

import { useTranslations } from "next-intl";
import { Toggle } from "@devdigest/ui";
import { useSettings, useUpdateSettings } from "@/lib/hooks";
import { SectionTitle } from "../SectionTitle";

/** Settings -> Translate: shows or hides the Translate icon everywhere. */
export function SettingsTranslate() {
  const t = useTranslations("settings.translate");
  const { data: settings } = useSettings();
  const update = useUpdateSettings();
  return (
    <div style={{ maxWidth: 640 }}>
      <SectionTitle title={t("title")} body={t("body")} />
      {settings && (
        <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14 }}>
          <Toggle on={settings.translate_enabled === true} onChange={(on) => update.mutate({ translate_enabled: on })} />
          {t("label")}
        </label>
      )}
    </div>
  );
}
