"use client";

import { useTranslations } from "next-intl";
import { Translate } from "@/components/translate";
import { splitItemText } from "./helpers";

/** What Mason asks: the plain words, one line per comment, and his full text folded. */
export function ItemText({ title }: { title: string }) {
  const t = useTranslations("masonCommon");
  const { lines, full } = splitItemText(title);
  return (
    <>
      {lines.map((x, i) => <div key={i} style={{ marginTop: i ? 6 : 0 }}>{x}</div>)}
      {full && (
        <details style={{ marginTop: 6 }}>
          <summary style={{ cursor: "pointer", fontSize: 13 }}>{t("fullText")}</summary>
          <div style={{ marginTop: 4, fontSize: 13, overflowWrap: "anywhere" }}>{full}</div>
        </details>
      )}
      <Translate text={lines.join("\n")} />
    </>
  );
}
