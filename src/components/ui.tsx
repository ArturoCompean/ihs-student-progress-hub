import { CircleAlert, CircleCheck, CircleDashed, SearchCheck, TriangleAlert, Trophy } from "lucide-react";
import { statusStyle, type AcademicStatus } from "@/lib/status";

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-line bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${className}`}>{children}</section>;
}

export function CardHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
      <div>
        <h2 className="font-display text-base font-bold tracking-tight">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

const STATUS_ICON = {
  CircleCheck, CircleAlert, TriangleAlert, Trophy, SearchCheck, CircleDashed,
} as const;

export function StatusBadge({ status, label }: { status: AcademicStatus; label: string }) {
  const s = statusStyle[status];
  const Icon = STATUS_ICON[s.icon as keyof typeof STATUS_ICON];
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${s.badge}`}>
      <Icon className="h-3 w-3" aria-hidden />
      {label}
    </span>
  );
}

/** Actual progress bar with a marker for expected progress. */
export function ProgressCompare({ actual, expected, status, compact = false }: { actual: number | null; expected: number | null; status: AcademicStatus; compact?: boolean }) {
  const a = Math.max(0, Math.min(100, actual ?? 0));
  const e = expected === null ? null : Math.max(0, Math.min(100, expected));
  return (
    <div className="flex items-center gap-3">
      <div className={`relative w-full min-w-[80px] overflow-visible rounded-full bg-slate-100 dark:bg-white/10 ${compact ? "h-1.5" : "h-2"}`}>
        <div className={`h-full rounded-full ${statusStyle[status].bar}`} style={{ width: `${a}%` }} />
        {e !== null && (
          <span className="absolute -top-1 h-[calc(100%+8px)] w-0.5 rounded bg-ink/70" style={{ left: `calc(${e}% - 1px)` }} aria-hidden />
        )}
      </div>
      {!compact && <span className="w-24 shrink-0 text-right text-xs tabular-nums text-muted"><b className="font-semibold text-ink">{actual === null ? "—" : `${Math.round(a)}%`}</b>{e !== null && <> / {Math.round(e)}%</>}</span>}
    </div>
  );
}

export function CourseChip({ name, color, provider }: { name: string; color: string; provider?: string }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset" style={{ background: `${color}14`, color: "var(--ink)", boxShadow: `inset 0 0 0 1px ${color}40` }}>
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
      <span className="truncate">{name}</span>
      {provider && <span className="shrink-0 text-muted">· {provider}</span>}
    </span>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}
