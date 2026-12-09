"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Bell, BellRing, BookOpen, CalendarRange, ChartNoAxesCombined, Circle, Clock, FileSpreadsheet, FileText, GraduationCap,
  LayoutDashboard, ListTodo, Menu, MessagesSquare, Presentation, QrCode, ScanLine, Settings, Users, X,
} from "lucide-react";
import { Link, usePathname } from "@/i18n/navigation";
import type { NavItem } from "@/lib/nav";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Bell, BellRing, BookOpen, CalendarRange, ChartNoAxesCombined, Clock, FileSpreadsheet, FileText, GraduationCap,
  LayoutDashboard, ListTodo, MessagesSquare, Presentation, QrCode, ScanLine, Settings, Users,
};

function Icon({ name, className }: { name: string; className?: string }) {
  const C = ICONS[name] ?? Circle;
  return <C className={className} />;
}

function Items({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const t = useTranslations();
  const pathname = usePathname();
  return (
    <ul className="space-y-0.5">
      {items.map((item) => {
        const active = pathname === item.href || (item.href.split("/").length > 2 && pathname.startsWith(item.href));
        if (item.phase) {
          return (
            <li key={item.key}>
              <span className="flex cursor-not-allowed items-center gap-3 rounded-lg px-3 py-2 text-sm text-brand-300/60" title={t("common.comingPhase", { phase: item.phase })}>
                <Icon name={item.icon} className="h-4 w-4 shrink-0" />
                <span className="flex-1 truncate">{t(`nav.${item.key}`)}</span>
                <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold text-brand-300/70">F{item.phase}</span>
              </span>
            </li>
          );
        }
        return (
          <li key={item.key}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${active ? "bg-white/10 text-white ring-1 ring-white/10" : "text-brand-100 hover:bg-white/5 hover:text-white"}`}
            >
              <Icon name={item.icon} className={`h-4 w-4 shrink-0 ${active ? "text-gold-400" : ""}`} />
              <span className="truncate">{t(`nav.${item.key}`)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function SidebarNav({ items }: { items: NavItem[] }) {
  return <Items items={items} />;
}

export function MobileNav({ items, header }: { items: NavItem[]; header: React.ReactNode }) {
  const t = useTranslations("common");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={t("menu")} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-card shadow-sm lg:hidden">
        <Menu className="h-4 w-4" />
      </button>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-brand-950/60" onClick={() => setOpen(false)} />
          <nav className="absolute inset-y-0 left-0 flex w-72 flex-col bg-brand-900 p-4">
            <div className="mb-6 flex items-center justify-between">
              {header}
              <button type="button" onClick={() => setOpen(false)} aria-label={t("close")} className="text-brand-200 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <Items items={items} onNavigate={() => setOpen(false)} />
          </nav>
        </div>
      )}
    </>
  );
}
