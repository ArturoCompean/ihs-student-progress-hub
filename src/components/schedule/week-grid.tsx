"use client";

import { useTranslations } from "next-intl";
import { MapPin, Plus } from "lucide-react";
import { toHHMM, toMinutes } from "@/lib/schedule";

export type GridBlock = {
  key: string;
  day: number; // ISO weekday
  starts_at: string;
  ends_at: string;
  course: string;
  color: string;
  provider: string;
  provider_color?: string;
  location: string;
  badge?: string;
  muted?: boolean;
};
export type GridPeriod = { starts_at: string; ends_at: string; label?: string | null };

type Props = {
  blocks: GridBlock[];
  periods: GridPeriod[]; // bell schedule rows shown as guides
  days?: number[];
  dayLabels?: Record<number, string>; // e.g. dates under the weekday name
  highlightDay?: number;
  onSelectBlock?: (key: string) => void;
  onSelectEmpty?: (day: number, period: GridPeriod) => void;
  selectedKey?: string;
  selectedCells?: Set<string>; // `${day}:${starts_at}` (bulk picker)
  pxPerMinute?: number;
};

/**
 * Time-scaled weekly grid. Blocks are positioned by their real start/end so non-standard times
 * render correctly; bell periods are drawn as guide rows (and are clickable to add a block).
 */
export function WeekGrid({
  blocks, periods, days = [1, 2, 3, 4, 5], dayLabels, highlightDay, onSelectBlock, onSelectEmpty, selectedKey, selectedCells, pxPerMinute = 1.15,
}: Props) {
  const t = useTranslations();
  const times = [...periods.flatMap((p) => [toMinutes(p.starts_at), toMinutes(p.ends_at)]), ...blocks.flatMap((b) => [toMinutes(b.starts_at), toMinutes(b.ends_at)])];
  const start = Math.floor((Math.min(...times, 8 * 60) - 15) / 30) * 30;
  const end = Math.ceil((Math.max(...times, 15 * 60) + 15) / 30) * 30;
  const height = (end - start) * pxPerMinute;
  const y = (t: string) => (toMinutes(t) - start) * pxPerMinute;
  const uniquePeriods = periods.filter((p, i, a) => a.findIndex((q) => q.starts_at === p.starts_at && q.ends_at === p.ends_at) === i);
  const hours: number[] = [];
  for (let m = Math.ceil(start / 60) * 60; m < end; m += 60) hours.push(m);

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[640px]">
        <div className="grid border-b border-line" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` }}>
          <div />
          {days.map((d) => (
            <div key={d} className={`px-2 py-2.5 text-center ${highlightDay === d ? "text-brand-700 dark:text-brand-300" : ""}`}>
              <p className="text-xs font-bold uppercase tracking-wider">{t(`days.${d}`)}</p>
              {dayLabels?.[d] && <p className="text-[11px] text-muted">{dayLabels[d]}</p>}
            </div>
          ))}
        </div>
        <div className="relative grid" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))`, height }}>
          <div className="relative">
            {hours.map((m) => (
              <span key={m} className="absolute right-2 -translate-y-1/2 text-[10px] tabular-nums text-muted" style={{ top: (m - start) * pxPerMinute }}>
                {toHHMM(m)}
              </span>
            ))}
          </div>
          {days.map((d) => (
            <div key={d} className={`relative border-l border-line ${highlightDay === d ? "bg-brand-50/50 dark:bg-white/[0.03]" : ""}`}>
              {hours.map((m) => (
                <span key={m} className="absolute inset-x-0 border-t border-dashed border-line/70" style={{ top: (m - start) * pxPerMinute }} />
              ))}
              {uniquePeriods.map((p) => {
                const cellKey = `${d}:${p.starts_at}`;
                const picked = selectedCells?.has(cellKey);
                const occupied = blocks.some((b) => b.day === d && toMinutes(b.starts_at) < toMinutes(p.ends_at) && toMinutes(p.starts_at) < toMinutes(b.ends_at));
                if (!onSelectEmpty || (occupied && !selectedCells) || picked) return null;
                return (
                  <button
                    type="button"
                    key={cellKey}
                    onClick={() => onSelectEmpty(d, p)}
                    className={`group absolute inset-x-1 flex items-center justify-center rounded-lg border border-dashed text-xs transition ${
                      picked ? "z-10 border-brand-500 bg-brand-500/15 text-brand-700 dark:text-brand-200" : "border-transparent text-transparent hover:border-brand-300 hover:bg-brand-50 hover:text-brand-600 dark:hover:bg-white/5"
                    }`}
                    style={{ top: y(p.starts_at) + 2, height: (toMinutes(p.ends_at) - toMinutes(p.starts_at)) * pxPerMinute - 4 }}
                    aria-label={`${t(`days.${d}`)} ${p.starts_at}`}
                  >
                    <Plus className="h-4 w-4" />
                    <span className="ml-1 hidden sm:inline">{p.starts_at}</span>
                  </button>
                );
              })}
              {blocks
                .filter((b) => b.day === d)
                .map((b) => {
                  const h = (toMinutes(b.ends_at) - toMinutes(b.starts_at)) * pxPerMinute - 4;
                  const Tag = onSelectBlock ? "button" : "div";
                  return (
                    <Tag
                      key={b.key}
                      {...(onSelectBlock ? { type: "button" as const, onClick: () => onSelectBlock(b.key) } : {})}
                      className={`absolute inset-x-1 overflow-hidden rounded-lg border-l-4 px-2 py-1.5 text-left shadow-sm transition ${
                        selectedKey === b.key ? "ring-2 ring-brand-500 ring-offset-1 ring-offset-card" : ""
                      } ${onSelectBlock ? "hover:brightness-95 dark:hover:brightness-110" : ""} ${b.muted ? "opacity-50" : ""}`}
                      style={{ top: y(b.starts_at) + 2, height: h, borderColor: b.color, background: `color-mix(in srgb, ${b.color} 14%, var(--card))` }}
                    >
                      <p className="truncate text-[11px] font-bold uppercase leading-tight tracking-wide">{b.course}</p>
                      <p className="truncate text-[10px] font-semibold uppercase tracking-wider" style={{ color: b.provider_color ?? b.color }}>{b.provider}</p>
                      {h > 52 && (
                        <p className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-muted">
                          <MapPin className="h-2.5 w-2.5 shrink-0" />
                          {b.starts_at}–{b.ends_at} · {b.location}
                        </p>
                      )}
                      {b.badge && <span className="absolute right-1 top-1 rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">{b.badge}</span>}
                    </Tag>
                  );
                })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
