/**
 * Writes a FICTIONAL student + parent list (samples/roster/alumnos-ejemplo.xlsx) for trying the roster import:
 * new students, a sibling of a demo student (links to the existing parent), an existing student, and rows with errors.
 *   node scripts/generate-sample-roster.mts
 */
import ExcelJS from "exceljs";
import { mkdirSync, writeFileSync } from "node:fs";

const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet("Alumnos");
ws.addRow(["Lista de alumnos IHS 2026-2027 (datos ficticios)"]);
ws.addRow(["Matrícula", "Nombre(s)", "Apellidos", "Correo del alumno", "Grado", "Grupo",
  "Nombre de la madre", "Correo de la madre", "Teléfono de la madre", "Nombre del padre", "Correo del padre", "Teléfono del padre"]);
const rows = [
  ["IHS-2501", "Sofía", "Ramírez Treviño", "sofia.ramirez@demo.ihs.school", "10°", "A", "Laura Treviño", "laura.trevino.familia@demo.ihs.school", "+52 81 5555 2001", "Jorge Ramírez", "jorge.ramirez.familia@demo.ihs.school", ""],
  ["IHS-2502", "Mateo", "Ramírez Treviño", "", "12", "A", "Laura Treviño", "laura.trevino.familia@demo.ihs.school", "+52 81 5555 2001", "", "", ""],
  ["IHS-2503", "Lucía", "Smith", "", "9th Grade", "C", "Emily Smith", "emily.smith.familia@demo.ihs.school", "", "", "", ""],
  ["IHS-2504", "Diego", "Hernández Soto", "diego.hernandez@demo.ihs.school", "Undécimo", "B", "", "", "", "Ramón Hernández", "", "+52 81 5555 2004"],
  ["IHS-2401", "John", "Smith", "john.smith@demo.ihs.school", "11", "A", "Emily Smith", "emily.smith.familia@demo.ihs.school", "", "", "", ""],
  ["IHS-2505", "Valeria", "Ortiz", "correo-invalido", "Kinder", "A", "", "", "", "", "", ""],
  ["IHS-2506", "Andrés", "Cantú Lara", "", "10", "B", "", "", "", "Mariana Torres", "mariana.torres@demo.ihs.school", ""],
];
for (const r of rows) ws.addRow(r);
ws.getRow(2).font = { bold: true };
ws.columns.forEach((c) => { c.width = 22; });
mkdirSync("samples/roster", { recursive: true });
writeFileSync("samples/roster/alumnos-ejemplo.xlsx", Buffer.from(await wb.xlsx.writeBuffer()));
console.log("fictional roster written to samples/roster/alumnos-ejemplo.xlsx");
