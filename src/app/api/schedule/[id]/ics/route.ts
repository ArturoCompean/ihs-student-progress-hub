import { NextResponse, type NextRequest } from "next/server";
import { getCurrentProfile } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import { activeSlots, studentHeader } from "@/lib/queries/schedule";
import { schoolToday } from "@/lib/queries/student";
import { buildIcs } from "@/lib/schedule";

export const dynamic = "force-dynamic";

/** Downloads a student's weekly Learning Hub schedule as an .ics calendar. RLS decides access. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const locale = req.nextUrl.searchParams.get("locale") === "en" ? "en" : "es";
  const profile = await getCurrentProfile();
  if (!profile) return new NextResponse("Unauthorized", { status: 401 });
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse("Not found", { status: 404 });

  const data = await withUser(profile.id, async (tx) => {
    const student = await studentHeader(tx, id, locale);
    if (!student) return null;
    const slots = await activeSlots(tx, id, locale, schoolToday());
    const [year] = await tx<{ ends_on: string }[]>`select ends_on::text from school_years where is_current`;
    const [settings] = await tx<{ school_timezone: string }[]>`select school_timezone from app_settings`;
    return { student, slots, yearEnd: year?.ends_on ?? "2099-12-31", tz: settings?.school_timezone ?? "America/Mexico_City" };
  });
  if (!data) return new NextResponse("Not found", { status: 404 });

  const ics = buildIcs(
    data.slots.map((s) => ({ ...s, title: `${s.course} · ${s.provider}`, description: "IHS Learning Hub" })),
    { calendarName: `IHS · ${data.student.name}`, tz: data.tz, yearEnd: data.yearEnd },
  );
  const filename = `ihs-${data.student.student_code}.ics`;
  return new NextResponse(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
