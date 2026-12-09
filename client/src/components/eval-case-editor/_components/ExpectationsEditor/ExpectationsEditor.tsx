/* ExpectationsEditor — add / edit / remove expectations (AC-12). File is chosen from the diff files. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { EvalExpectation } from "@devdigest/shared/contracts/eval-pipeline";
import { SEVERITIES, CATEGORIES } from "../../constants";
import { s } from "../../styles";

export interface ExpectationsEditorProps {
  expectations: EvalExpectation[];
  files: string[];
  /** Indexes pointing outside the diff (AC-10). */
  outside: number[];
  onChange: (next: EvalExpectation[]) => void;
  onAdd: () => void;
}

const num = (v: string) => (v === "" ? 0 : Number(v));

export function ExpectationsEditor({ expectations, files, outside, onChange, onAdd }: ExpectationsEditorProps) {
  const t = useTranslations("eval");
  const patch = (i: number, p: Partial<EvalExpectation>) =>
    onChange(expectations.map((e, k) => (k === i ? { ...e, ...p } : e)));

  return (
    <section aria-label={t("caseEditor.expectations.title")} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={s.row}>
        <strong style={{ fontSize: 13 }}>{t("caseEditor.expectations.title")}</strong>
        <span style={s.spacer} />
        <Button size="sm" icon="Plus" onClick={onAdd}>
          {t("caseEditor.expectations.add")}
        </Button>
      </div>
      {expectations.map((e, i) => {
        const n = i + 1;
        const id = `exp-${e.id}`;
        const options = files.includes(e.file) ? files : [e.file, ...files];
        return (
          <div key={e.id} role="group" aria-label={`${t("caseEditor.expectations.title")} ${n}`} style={s.expCard}>
            <div style={s.expRow}>
              <div>
                <label htmlFor={`${id}-kind`} style={s.label}>{t("caseEditor.expectations.kind")}</label>
                <select id={`${id}-kind`} style={s.field} value={e.kind}
                  onChange={(ev) => patch(i, { kind: ev.target.value as EvalExpectation["kind"] })}>
                  <option value="must_find">{t("caseEditor.expectations.mustFind")}</option>
                  <option value="must_not_flag">{t("caseEditor.expectations.mustNotFlag")}</option>
                </select>
              </div>
              <div>
                <label htmlFor={`${id}-file`} style={s.label}>{t("caseEditor.expectations.file")}</label>
                <select id={`${id}-file`} style={s.field} value={e.file} onChange={(ev) => patch(i, { file: ev.target.value })}>
                  {options.map((f) => (
                    <option key={f || "_"} value={f}>{f}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`${id}-start`} style={s.label}>{t("caseEditor.expectations.startLine")}</label>
                <input id={`${id}-start`} type="number" min={1} style={s.field} value={e.start_line}
                  onChange={(ev) => patch(i, { start_line: num(ev.target.value) })} />
              </div>
              <div>
                <label htmlFor={`${id}-end`} style={s.label}>{t("caseEditor.expectations.endLine")}</label>
                <input id={`${id}-end`} type="number" min={1} style={s.field} value={e.end_line}
                  onChange={(ev) => patch(i, { end_line: num(ev.target.value) })} />
              </div>
            </div>
            <div style={s.expRow}>
              <div>
                <label htmlFor={`${id}-sev`} style={s.label}>{t("caseEditor.expectations.severity")}</label>
                <select id={`${id}-sev`} style={s.field} value={e.severity ?? ""}
                  onChange={(ev) => patch(i, { severity: (ev.target.value || null) as EvalExpectation["severity"] })}>
                  <option value="" />
                  {SEVERITIES.map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor={`${id}-cat`} style={s.label}>{t("caseEditor.expectations.category")}</label>
                <select id={`${id}-cat`} style={s.field} value={e.category ?? ""}
                  onChange={(ev) => patch(i, { category: (ev.target.value || null) as EvalExpectation["category"] })}>
                  <option value="" />
                  {CATEGORIES.map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </div>
              <div style={{ gridColumn: "span 2" }}>
                <label htmlFor={`${id}-note`} style={s.label}>{t("caseEditor.expectations.note")}</label>
                <input id={`${id}-note`} style={s.field} value={e.note ?? ""}
                  onChange={(ev) => patch(i, { note: ev.target.value || null })} />
              </div>
            </div>
            {outside.includes(i) && (
              <div role="alert" style={s.banner("err")}>{t("caseEditor.outsideDiff")}</div>
            )}
            <div>
              <Button size="sm" kind="ghost" icon="Trash" aria-label={`${t("caseEditor.expectations.remove")} ${n}`}
                onClick={() => onChange(expectations.filter((_, k) => k !== i))}>
                {t("caseEditor.expectations.remove")}
              </Button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
