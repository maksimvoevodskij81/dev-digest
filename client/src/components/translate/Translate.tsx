"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import { MASON_TRANSLATE_MAX } from "@devdigest/shared/contracts/mason";
import { useSettings } from "@/lib/hooks";
import { useTranslation } from "@/lib/hooks/mason";
import { s } from "./styles";

/** A small icon that opens the text explained in Russian. Nothing at all while the setting is off. */
export function Translate({ text }: { text: string }) {
  const on = useSettings().data?.translate_enabled === true;
  return on && text.trim() ? <TranslateIcon text={text.trim().slice(0, MASON_TRANSLATE_MAX)} /> : null;
}

function TranslateIcon({ text }: { text: string }) {
  const t = useTranslations("shell.translate");
  const [open, setOpen] = useState(false);
  const q = useTranslation(text, open);
  return (
    <div>
      <button
        type="button"
        style={s.icon}
        title={t("label")}
        aria-label={t("label")}
        aria-expanded={open}
        onClick={() => {
          // a second click after an error asks again
          if (open && q.isError) void q.refetch();
          else setOpen(!open);
        }}
      >
        <Icon.Languages size={14} aria-hidden="true" />
      </button>
      {open && (
        <div role="status">
          {q.isFetching && <div style={s.text}>{t("loading")}</div>}
          {!q.isFetching && q.data && <div lang="ru" style={s.text}>{q.data.text}</div>}
          {!q.isFetching && q.isError && <div style={s.error}>{t("failed", { message: q.error.message })}</div>}
        </div>
      )}
    </div>
  );
}
