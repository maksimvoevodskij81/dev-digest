"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useMasonRuns } from "@/lib/hooks/mason";
import { s } from "./styles";

/** Says once per page why there are no buttons; the switch is in the inbox. */
export function MasonButtonsOffNote() {
  const t = useTranslations("masonCommon.decision");
  const runs = useMasonRuns().data;
  if (!runs || runs.writesEnabled) return null;
  return (
    <div style={{ ...s.note, marginBottom: 10 }}>
      {t("off")} <Link href="/mason/inbox" style={{ color: "var(--accent-text)", textDecoration: "underline" }}>{t("turnOn")}</Link>
    </div>
  );
}
