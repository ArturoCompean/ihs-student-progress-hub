"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { HistoryPoint } from "@/lib/queries/progress";

/**
 * Progress over time for one enrollment: actual progress (solid line, trusted records only), the expected
 * pace from start to target end (dashed), a "today" rule, and a hover tooltip per report.
 * Drops waiting for review are hollow amber markers; rejected records are not drawn on the line.
 */
export function ProgressChart({ points, start, end, today }: { points: HistoryPoint[]; start: string; end: string; today: string }) {
  const t = useTranslations("progress.chart");
  const locale = useLocale();
  const [hover, setHover] = useState<number | null>(null);
  const W = 560, H = 200, L = 34, R = 12, T = 12, B = 26;
  const t0 = Date.parse(start), t1 = Math.max(Date.parse(end), t0 + 86400000);
  const x = (d: string) => L + ((Math.min(Math.max(Date.parse(d), t0), t1) - t0) / (t1 - t0)) * (W - L - R);
  const y = (v: number) => T + (1 - Math.min(100, Math.max(0, v)) / 100) * (H - T - B);
  const trusted = points.filter((p) => p.progress !== null && (p.review === "none" || p.review === "accepted"));
  const line = trusted.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)},${y(p.progress!).toFixed(1)}`).join(" ");
  const shown = points.filter((p) => p.progress !== null && p.review !== "rejected");
  const fmt = (d: string) => new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((k) => new Date(t0 + k * (t1 - t0)).toISOString().slice(0, 10));
  const h = hover !== null ? shown[hover] : null;

  if (!shown.length) {
    const grades = points.filter((p) => p.grade !== null);
    return <p className="rounded-lg bg-surface px-3 py-6 text-center text-xs text-muted">{grades.length ? t("gradeOnly") : t("empty")}</p>;
  }

  return (
    <figure className="relative">
      <div className="mb-1 flex flex-wrap gap-4 text-[11px] text-muted">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-brand-600 dark:bg-brand-300" />{t("actual")}</span>
        <span className="flex items-center gap-1.5"><span className="h-0 w-4 border-t-2 border-dashed border-slate-400" />{t("expected")}</span>
        {points.some((p) => p.review === "pending") && <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border-2 border-amber-500" />{t("pending")}</span>}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full overflow-visible" role="img" aria-label={t("aria")}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          // Nearest report to the pointer: the hit area is the whole plot, never smaller than the marks.
          const box = e.currentTarget.getBoundingClientRect();
          const vx = ((e.clientX - box.left) / box.width) * W;
          let best = 0;
          shown.forEach((p, i) => { if (Math.abs(x(p.date) - vx) < Math.abs(x(shown[best].date) - vx)) best = i; });
          setHover(best);
        }}>
        {[0, 25, 50, 75, 100].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="stroke-slate-200 dark:stroke-white/10" strokeWidth={1} />
            <text x={L - 6} y={y(v) + 3} textAnchor="end" className="fill-slate-500 text-[10px] dark:fill-slate-400">{v}%</text>
          </g>
        ))}
        {ticks.map((d, i) => (
          <text key={d} x={x(d)} y={H - 6} textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"} className="fill-slate-500 text-[10px] dark:fill-slate-400">{fmt(d)}</text>
        ))}
        <line x1={x(start)} y1={y(0)} x2={x(end)} y2={y(100)} className="stroke-slate-400" strokeWidth={2} strokeDasharray="5 4" />
        {Date.parse(today) > t0 && Date.parse(today) < t1 && (
          <g>
            <line x1={x(today)} x2={x(today)} y1={T} y2={H - B} className="stroke-gold-500" strokeWidth={1} />
            <text x={x(today) + 4} y={T + 9} className="fill-gold-600 text-[10px] font-semibold">{t("today")}</text>
          </g>
        )}
        <path d={line} fill="none" className="stroke-brand-600 dark:stroke-brand-300" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {shown.map((p, i) => (
          <g key={`${p.date}-${i}`}>
            <circle cx={x(p.date)} cy={y(p.progress!)} r={p.review === "pending" ? 5 : 4}
              className={p.review === "pending" ? "fill-card stroke-amber-500" : "fill-brand-600 stroke-card dark:fill-brand-300"} strokeWidth={2} />
            <circle cx={x(p.date)} cy={y(p.progress!)} r={10} fill="transparent" onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}
              aria-label={`${p.date}: ${p.progress}%`} className="outline-none" />
          </g>
        ))}
        {h && <line x1={x(h.date)} x2={x(h.date)} y1={T} y2={H - B} className="pointer-events-none stroke-slate-400" strokeWidth={1} />}
      </svg>
      {h && (
        <div className="pointer-events-none absolute top-6 z-10 min-w-[150px] -translate-x-1/2 rounded-lg border border-line bg-card px-3 py-2 text-xs shadow-lg"
          style={{ left: `${(x(h.date) / W) * 100}%` }}>
          <p className="font-semibold">{fmt(h.date)}</p>
          <p className="tabular-nums">{t("actual")}: <b>{h.progress}%</b></p>
          {h.expected !== null && <p className="tabular-nums text-muted">{t("expected")}: {Math.round(h.expected)}%</p>}
          {h.grade !== null && <p className="tabular-nums text-muted">{t("grade")}: {h.grade}%</p>}
          {h.missing !== null && <p className="tabular-nums text-muted">{t("missing", { count: h.missing })}</p>}
          {h.review === "pending" && <p className="font-semibold text-amber-700 dark:text-amber-300">{t("pending")}</p>}
        </div>
      )}
      <details className="mt-1 text-xs">
        <summary className="cursor-pointer text-muted">{t("table")}</summary>
        <table className="mt-1 w-full text-left tabular-nums">
          <thead className="text-muted"><tr><th className="py-1 font-medium">{t("date")}</th><th className="font-medium">{t("actual")}</th><th className="font-medium">{t("expected")}</th><th className="font-medium">{t("grade")}</th><th className="font-medium">{t("reviewCol")}</th></tr></thead>
          <tbody>
            {points.map((p, i) => (
              <tr key={i} className="border-t border-line">
                <td className="py-1">{p.date}</td><td>{p.progress ?? "—"}{p.progress !== null && "%"}</td><td>{p.expected === null ? "—" : `${Math.round(p.expected)}%`}</td>
                <td>{p.grade === null ? "—" : `${p.grade}%`}</td><td>{t(`review.${p.review}` as "review.none")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
