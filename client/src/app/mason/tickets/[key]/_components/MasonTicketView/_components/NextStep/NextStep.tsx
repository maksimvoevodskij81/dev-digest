"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { MasonTicket } from "@devdigest/shared/contracts/mason";
import { s } from "../../styles";

/* Read only: the command is shown as the CLI printed it. Copy puts text on the clipboard, nothing else. */
export function NextStep({ next }: { next: MasonTicket["next"] }) {
  const t = useTranslations("masonTicket.next");
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!next) return;
    try {
      await navigator.clipboard.writeText(next.command);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section aria-labelledby="mt-next">
      <h2 id="mt-next" style={s.h2}>{t("title")}</h2>
      {next === null ? (
        <p style={s.muted}>{t("none")}</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={s.row}>
            <strong>{next.paid ? t("paid") : t("free")}</strong>
            <Button kind="secondary" size="sm" icon="Copy" onClick={() => void copy()}>
              {t("copy")}
            </Button>
            {copied && <span role="status">{t("copied")}</span>}
          </div>
          <code style={s.code}>{next.command}</code>
          <p style={{ margin: 0 }}>{next.why}</p>
        </div>
      )}
    </section>
  );
}
