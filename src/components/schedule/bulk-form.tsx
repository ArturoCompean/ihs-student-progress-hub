"use client";

import { useMemo, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { bulkApplyAction, type ActionResult } from "@/app/actions/schedule";
import type { BellPeriod, Location } from "@/lib/queries/schedule";
import { WeekGrid } from "./week-grid";
import { Field, ResultMessage, inputCls } from "./form-bits";

type Course = { id: string; name: string; provider: string; color: string; provider_color: string };
type Enrolled = { course_id: string; student_id: string; name: string; grade: string; group_name: string | null };

export function BulkForm({ courses, enrolled, bell, locations, today }: { courses: Course[]; enrolled: Enrolled[]; bell: BellPeriod[]; locations: Location[]; today: string }) {
  const t = useTranslations("schedule");
  const locale = useLocale() as "es" | "en";
  const [courseId, setCourseId] = useState(courses[0]?.id ?? "");
  const [students, setStudents] = useState<Set<string>>(new Set());
  const [cells, setCells] = useState<Set<string>>(new Set());
  const [locationId, setLocationId] = useState(locations[0]?.id ?? "");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState("");
  const [replace, setReplace] = useState(true);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();

  const course = courses.find((c) => c.id === courseId);
  const list = useMemo(() => enrolled.filter((e) => e.course_id === courseId), [enrolled, courseId]);
  const toggle = (set: Set<string>, key: string) => {
    const n = new Set(set);
    if (n.has(key)) n.delete(key); else n.add(key);
    return n;
  };
  const previewBlocks = [...cells].map((k) => {
    const [day, start] = k.split(":");
    const bp = bell.find((b) => b.day_of_week === Number(day) && b.starts_at === `${start}:${k.split(":")[2]}`);
    return bp && course ? { key: k, day: bp.day_of_week, starts_at: bp.starts_at, ends_at: bp.ends_at, course: course.name, color: course.color, provider: course.provider, provider_color: course.provider_color, location: locations.find((l) => l.id === locationId)?.name ?? "" } : null;
  }).filter((b) => b !== null);

  const submit = () =>
    start(async () => {
      const patterns = [...cells].map((k) => {
        const [day, hh, mm] = k.split(":");
        const bp = bell.find((b) => b.day_of_week === Number(day) && b.starts_at === `${hh}:${mm}`)!;
        return { dayOfWeek: bp.day_of_week, startsAt: bp.starts_at, endsAt: bp.ends_at, bellPeriodId: bp.id };
      });
      setResult(await bulkApplyAction({ courseId, studentIds: [...students], patterns, locationId, effectiveFrom: from, effectiveTo: to || undefined, replaceExisting: replace, locale }));
    });

  return (
    <div className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
      <div className="space-y-4">
        <Field label={t("bulkPage.chooseCourse")}>
          <select value={courseId} onChange={(e) => { setCourseId(e.target.value); setStudents(new Set()); setResult(null); }} className={inputCls}>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.provider}</option>)}
          </select>
        </Field>
        <div>
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted">{t("bulkPage.students")} ({list.length})</p>
            <button type="button" onClick={() => setStudents(new Set(list.map((s) => s.student_id)))} className="text-xs font-semibold text-brand-600 hover:underline dark:text-brand-300">{t("bulkPage.selectAll")}</button>
          </div>
          <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto rounded-lg border border-line bg-card p-2">
            {list.map((s) => (
              <li key={s.student_id}>
                <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-surface">
                  <input type="checkbox" checked={students.has(s.student_id)} onChange={() => setStudents(toggle(students, s.student_id))} className="accent-brand-700" />
                  <span className="flex-1 truncate">{s.name}</span>
                  <span className="text-xs text-muted">{s.grade} {s.group_name}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
        <Field label={t("location")}>
          <select value={locationId} onChange={(e) => setLocationId(e.target.value)} className={inputCls}>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t("effectiveFrom")}><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls} /></Field>
          <Field label={t("effectiveTo")}><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inputCls} /></Field>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} className="mt-0.5 accent-brand-700" />
          {t("bulkPage.replace")}
        </label>
        <ResultMessage result={result} />
        <button type="button" disabled={pending || !students.size || !cells.size} onClick={submit} className="w-full rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-800 disabled:opacity-50">
          {pending ? t("saving") : t("bulkPage.apply", { count: students.size })}
        </button>
      </div>
      <div>
        <p className="mb-2 text-xs font-medium text-muted">{t("bulkPage.pattern")} · {t("bulkPage.pickPeriods")}</p>
        <div className="rounded-xl border border-line bg-card p-2">
          <WeekGrid
            blocks={previewBlocks}
            periods={bell.filter((b) => b.day_of_week === 1)}
            selectedCells={cells}
            onSelectEmpty={(day, p) => setCells(toggle(cells, `${day}:${p.starts_at}`))}
            onSelectBlock={(key) => setCells(toggle(cells, key))}
          />
        </div>
      </div>
    </div>
  );
}
