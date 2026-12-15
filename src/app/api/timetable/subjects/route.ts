import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { getCurrentProfile } from "@/lib/auth/session";
import { getSubjects } from "@/lib/queries/timetable";

export const dynamic = "force-dynamic";

/** The subject abbreviations found in the timetables, to fill in the full names in Excel and upload them back. */
export async function GET() {
  const profile = await getCurrentProfile();
  if (profile?.role !== "admin") return new NextResponse("Forbidden", { status: 403 });
  const rows = await getSubjects(profile.id);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Materias");
  ws.columns = [
    { header: "Nivel", width: 14 }, { header: "Grados y grupos", width: 30 },
    { header: "Abreviatura en el horario", width: 24 }, { header: "Nombre completo de la materia", width: 46 },
  ];
  for (const r of rows) ws.addRow([r.level === "secundaria" ? "Secundaria" : "Preparatoria", r.groups, r.code, r.name]);
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A5F" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(Buffer.from(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="materias-abreviaturas.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
