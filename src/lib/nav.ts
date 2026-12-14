import type { Role } from "@/lib/auth/session";

/** Navigation per role. `phase` marks sections that are not built yet (shown disabled). */
export type NavItem = { key: string; href: string; icon: string; phase?: number };

export const NAV: Record<Role, NavItem[]> = {
  admin: [
    { key: "home", href: "/admin", icon: "LayoutDashboard" },
    { key: "students", href: "/admin/students", icon: "GraduationCap" },
    { key: "schedules", href: "/admin/schedules", icon: "CalendarRange" },
    { key: "imports", href: "/admin/imports", icon: "FileSpreadsheet" },
    { key: "progress", href: "/admin/progress", icon: "ChartNoAxesCombined" },
    { key: "assignments", href: "/admin/assignments", icon: "ListTodo" },
    { key: "requests", href: "/admin/requests", icon: "BellRing" },
    { key: "followUp", href: "/admin/follow-up", icon: "MessagesSquare" },
    { key: "teachers", href: "/admin/teachers", icon: "Presentation" },
    { key: "parents", href: "/admin/parents", icon: "Users", phase: 6 },
    { key: "courses", href: "/admin/courses", icon: "BookOpen", phase: 2 },
    { key: "attendance", href: "/admin/attendance", icon: "ScanLine", phase: 7 },
    { key: "reports", href: "/admin/reports", icon: "FileText", phase: 7 },
    { key: "settings", href: "/admin/settings", icon: "Settings", phase: 7 },
  ],
  coordinator: [
    { key: "home", href: "/admin", icon: "LayoutDashboard" },
    { key: "students", href: "/admin/students", icon: "GraduationCap" },
    { key: "schedules", href: "/admin/schedules", icon: "CalendarRange" },
    { key: "progress", href: "/admin/progress", icon: "ChartNoAxesCombined" },
    { key: "followUp", href: "/admin/follow-up", icon: "MessagesSquare" },
    { key: "assignments", href: "/admin/assignments", icon: "ListTodo" },
    { key: "requests", href: "/admin/requests", icon: "BellRing" },
    { key: "teachers", href: "/admin/teachers", icon: "Presentation" },
    { key: "reports", href: "/admin/reports", icon: "FileText", phase: 7 },
  ],
  teacher: [
    { key: "today", href: "/teacher", icon: "Clock" },
    { key: "myGroups", href: "/teacher/groups", icon: "Users" },
    { key: "schedules", href: "/teacher/schedules", icon: "CalendarRange" },
  ],
  student: [
    { key: "home", href: "/student", icon: "LayoutDashboard" },
    { key: "myCourses", href: "/student/courses", icon: "BookOpen", phase: 6 },
    { key: "mySchedule", href: "/student/schedule", icon: "CalendarRange" },
    { key: "pending", href: "/student/pending", icon: "ListTodo", phase: 6 },
    { key: "checkIn", href: "/student/check-in", icon: "QrCode", phase: 7 },
  ],
  parent: [
    { key: "home", href: "/parent", icon: "LayoutDashboard" },
    { key: "schedule", href: "/parent/schedule", icon: "CalendarRange" },
    { key: "children", href: "/parent/children", icon: "Users", phase: 6 },
    { key: "progress", href: "/parent/progress", icon: "ChartNoAxesCombined", phase: 6 },
    { key: "notifications", href: "/parent/notifications", icon: "Bell", phase: 7 },
  ],
};
