import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { getCurrentProfile } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

const ROSTER_TEMPLATE_HEADERS = [
  "Matrícula", "Nombre(s)", "Apellidos", "Correo del alumno", "Grado", "Grupo",
  "Nombre de la madre", "Correo de la madre", "Teléfono de la madre", "Nombre del padre", "Correo del padre", "Teléfono del padre",
];

/** Blank student list template (admins only), with two fictional example rows to delete. */
export async function GET() {
  const profile = await getCurrentProfile();
  if (profile?.role !== "admin") return new NextResponse("Forbidden", { status: 403 });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Alumnos");
  ws.addRow(ROSTER_TEMPLATE_HEADERS);
  ws.addRow(["IHS-9001", "Ejemplo", "Ficticio Uno", "", "10", "A", "Madre Ejemplo", "madre.ejemplo@correo.com", "", "", "", ""]);
  ws.addRow(["IHS-9002", "Ejemplo", "Ficticio Dos", "ejemplo.dos@correo.com", "11", "B", "", "", "", "Padre Ejemplo", "padre.ejemplo@correo.com", ""]);
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A5F" } };
  ws.columns.forEach((c) => { c.width = 22; });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(Buffer.from(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="plantilla-alumnos-ihs.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
