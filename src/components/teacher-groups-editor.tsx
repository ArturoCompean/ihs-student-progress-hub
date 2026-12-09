"use client";

import { useTransition } from "react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { assignGroupAction, removeGroupAction } from "@/app/actions/teachers";
import { ResultMessage, inputCls, useFormSubmit } from "@/components/schedule/form-bits";

export function TeacherGroupsEditor({
  teacherId, groups, allGroups, readOnly,
}: { teacherId: string; groups: { id: string; label: string; subject: string | null }[]; allGroups: { id: string; label: string }[]; readOnly: boolean }) {
  const t = useTranslations("adminTeachers");
  const [pending, start] = useTransition();
  const { result, pending: saving, onSubmit } = useFormSubmit(assignGroupAction);
  const available = allGroups.filter((g) => !groups.some((x) => x.id === g.id));
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {groups.length === 0 && <span className="text-xs text-muted">{t("none")}</span>}
        {groups.map((g) => (
          <span key={g.id} className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-xs ring-1 ring-line">
            <b>{g.label}</b>{g.subject && <span className="text-muted">· {g.subject}</span>}
            {!readOnly && (
              <button type="button" disabled={pending} onClick={() => start(async () => { await removeGroupAction(teacherId, g.id); })} aria-label={`${t("remove")} ${g.label}`} className="ml-0.5 text-muted hover:text-rose-600">
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        ))}
      </div>
      {!readOnly && available.length > 0 && (
        <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="teacherId" value={teacherId} />
          <select name="groupId" className={`${inputCls} mt-0 w-auto py-1.5 text-xs`} aria-label={t("groups")}>
            {available.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
          </select>
          <input name="subject" placeholder={t("subject")} maxLength={80} className={`${inputCls} mt-0 w-40 py-1.5 text-xs`} />
          <button type="submit" disabled={saving} className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60">{t("assign")}</button>
          {result && !result.ok && <ResultMessage result={result} />}
        </form>
      )}
    </div>
  );
}
