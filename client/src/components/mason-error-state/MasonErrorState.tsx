"use client";

import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { masonErrorKind, type MasonErrorKind } from "@/lib/mason";

const NS: Record<MasonErrorKind, string> = {
  MASON_NOT_INSTALLED: "notInstalled",
  MASON_HOME_MISSING: "homeMissing",
  MASON_TIMEOUT: "timeout",
  MASON_BAD_OUTPUT: "badOutput",
  MASON_UNSUPPORTED_SCHEMA: "unsupportedSchema",
  MASON_BUSY: "busy",
  MASON_CLI_ERROR: "cliError",
  MASON_ITEM_CLOSED: "itemClosed",
  MASON_WRITES_DISABLED: "writesDisabled",
  MASON_REFUSED: "refused",
  not_found: "notFound",
  network_error: "network",
  unknown: "unknown",
};

function detailString(error: unknown, key: string): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  const d = error.details;
  if (d && typeof d === "object") {
    const v = (d as Record<string, unknown>)[key];
    if (typeof v === "string" && v.length > 0) return v;
  }
  return undefined;
}

/** Error state for every Mason page. CLI text is rendered as plain React text only (AC-14, AC-40). */
export function MasonErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const t = useTranslations("masonCommon");
  const kind = masonErrorKind(error);
  const ns = `error.${NS[kind]}`;

  const cliPath = detailString(error, "cliPath");
  const flowHome = detailString(error, "flowHome");
  const excerpt = detailString(error, "excerpt");

  let body: string;
  if (kind === "MASON_NOT_INSTALLED") {
    body = cliPath ? t(`${ns}.body`, { path: cliPath }) : t(`${ns}.bodyNoPath`);
  } else if (kind === "MASON_HOME_MISSING") {
    body = flowHome ? t(`${ns}.body`, { folder: flowHome }) : t(`${ns}.bodyNoPath`);
  } else {
    body = t(`${ns}.body`);
  }

  return (
    <div
      role="alert"
      style={{ display: "flex", flexDirection: "column", gap: 8, padding: "32px 24px", maxWidth: 640 }}
    >
      <div style={{ fontSize: 16, fontWeight: 700, color: "var(--text-primary)" }}>{t(`${ns}.title`)}</div>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--text-secondary)" }}>{body}</p>
      {kind === "MASON_BAD_OUTPUT" && excerpt && (
        <>
          <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>{t(`${ns}.excerpt`, { excerpt })}</p>
          <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>{t(`${ns}.updateHint`)}</p>
        </>
      )}
      {kind !== "not_found" && (
        <div style={{ marginTop: 8 }}>
          <Button kind="secondary" icon="RefreshCw" onClick={onRetry}>
            {t("retry")}
          </Button>
        </div>
      )}
    </div>
  );
}
