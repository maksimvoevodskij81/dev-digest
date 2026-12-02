/* ImportSkillModal — upload a .md/.zip → server preview (nothing saved) →
   editable fields + ignored files + untrusted warning → Save = normal create
   with source "imported_url". */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, FormField, Icon, Modal } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useCreateSkill, useImportSkillPreview } from "../../../../../../lib/hooks/skills";
import { useToast } from "../../../../../../lib/toast";
import { SkillFormFields, cleanDraft, isDraftValid, type SkillDraft } from "../../../../../../components/skill-form";
import { IMPORT_ACCEPT, checkImportFile, fileToBase64 } from "./helpers";
import { s } from "./styles";

type LocalError = "tooLarge" | "readFailed" | null;

export function ImportSkillModal({ onClose, onCreated }: { onClose: () => void; onCreated?: (skill: Skill) => void }) {
  const t = useTranslations("skills");
  const toast = useToast();
  const preview = useImportSkillPreview();
  const create = useCreateSkill();
  const [draft, setDraft] = React.useState<SkillDraft | null>(null);
  const [localError, setLocalError] = React.useState<LocalError>(null);
  const [reading, setReading] = React.useState(false);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setLocalError(null);
    const problem = checkImportFile(file);
    if (problem) return setLocalError(problem);
    setReading(true);
    try {
      const content_base64 = await fileToBase64(file);
      preview.mutate(
        { filename: file.name, content_base64 },
        { onSuccess: (p) => setDraft({ name: p.name, description: p.description, type: p.type, body: p.body }) },
      );
    } catch {
      setLocalError("readFailed");
    } finally {
      setReading(false);
    }
  };

  const reset = () => {
    preview.reset();
    setDraft(null);
    setLocalError(null);
  };

  const save = () => {
    if (!draft) return;
    create.mutate(
      { ...cleanDraft(draft), source: "imported_url" },
      {
        onSuccess: (skill) => {
          toast.success(t("import.saved", { name: skill.name }));
          onCreated?.(skill);
          onClose();
        },
      },
    );
  };

  const busy = reading || preview.isPending;
  const meta = preview.data;

  return (
    <Modal
      width={760}
      title={t("import.title")}
      subtitle={t("import.subtitle")}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          {draft && (
            <Button kind="ghost" icon="Upload" onClick={reset} style={s.back}>
              {t("import.chooseAnother")}
            </Button>
          )}
          <Button kind="secondary" onClick={onClose}>
            {t("import.cancel")}
          </Button>
          {draft && (
            <Button kind="primary" icon="Check" onClick={save} disabled={!isDraftValid(draft)} loading={create.isPending}>
              {create.isPending ? t("import.saving") : t("import.save")}
            </Button>
          )}
        </div>
      }
    >
      <div style={s.body}>
        {!draft ? (
          <FormField label={t("import.fileLabel")} hint={t("import.fileHint")}>
            <input
              type="file"
              accept={IMPORT_ACCEPT}
              aria-label={t("import.fileLabel")}
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = ""; // let the user pick the same file again after an error
                void onFile(file);
              }}
              style={s.file}
            />
            {busy && <div style={s.note}>{t("import.reading")}</div>}
            {localError && (
              <div role="alert" style={s.error}>
                {t(`import.${localError}`)}
              </div>
            )}
            {!localError && preview.isError && (
              <div role="alert" style={s.error}>
                {t("import.previewFailed", { reason: preview.error.message })}
              </div>
            )}
          </FormField>
        ) : (
          <>
            <div role="note" style={s.warning}>
              <Icon.AlertTriangle size={15} style={s.warningIcon} />
              <span>{t("import.warning")}</span>
            </div>
            {meta && <div style={s.note}>{t("import.sourceFile", { file: meta.source_file })}</div>}
            <SkillFormFields value={draft} onChange={setDraft} />
            {meta && meta.ignored_files.length > 0 && (
              <FormField label={t("import.ignored")}>
                <ul style={s.ignored}>
                  {meta.ignored_files.map((f) => (
                    <li key={f} className="mono">
                      {f}
                    </li>
                  ))}
                </ul>
              </FormField>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
