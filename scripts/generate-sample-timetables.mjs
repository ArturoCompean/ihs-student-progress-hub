// Fictional group timetables laid out like aSc Timetables PDF exports (one page per group), plus a fictional
// IHS concentrado. Usage: node scripts/generate-sample-timetables.mjs  → samples/timetables/*.pdf|xlsx
import { chromium } from "playwright-core";
import ExcelJS from "exceljs";
import fs from "node:fs";

const OUT = "samples/timetables";
fs.mkdirSync(OUT, { recursive: true });
const SEC = [["Monday Ceremony", "7:40", "8:10"], ["1", "8:10", "9:00"], ["2", "9:00", "9:50"], ["Recess 1", "9:50", "10:20"], ["3", "10:20", "11:10"], ["4", "11:10", "12:00"], ["5", "12:00", "12:50"], ["Recess 2", "12:50", "1:20"], ["6", "1:20", "2:10"], ["7", "2:10", "3:00"]];
const PRE = [["Monday Ceremony", "7:40", "8:10"], ["1", "8:10", "9:00"], ["2", "9:00", "9:50"], ["3", "9:50", "10:40"], ["Recess 1", "10:40", "11:10"], ["4", "11:10", "12:00"], ["5", "12:00", "12:50"], ["6", "12:50", "1:40"], ["Recess 2", "1:40", "2:10"], ["7", "2:10", "3:00"]];
// Per day: 7 class slots; "X+" = this class lasts two periods (merged cell).
const SEC_DAYS = {
  "3° A SECUNDARIA": ["MAT ENG ESP HIST INF CT EF", "ENG MAT HIST ESP CHEM+ INF", "Ly_C MAT ENG ESP HIST CT ART", "MAT ESP ENG CHEM INF HIST EF", "ENG MAT ESP HIST ART INF Ly_C"],
  "3° B SECUNDARIA": ["ENG MAT HIST ESP CT INF EF", "MAT ENG ESP HIST INF CHEM+", "ESP Ly_C MAT ENG CT HIST ART", "HIST MAT ESP ENG CHEM INF EF", "MAT ENG HIST ESP INF ART Ly_C"],
};
const PRE_DAYS = Object.fromEntries(["1° A", "1° B", "2° A", "2° B", "3° A", "3° B"].map((g, i) => [`${g} PREPARATORIA`, [
  "PM ITL CN LIT EF HIST TUT", "CN PM ITL HIST+ LIT EF", "ITL CN PM LIT HIST TUT EF", "PM ITL CN LIT HIST EF TUT", "CN+ PM ITL LIT HIST",
].map((d, k) => (i + k) % 2 ? d : d)]));
const ROOMS = ["24", "25", "26", "27", "28", "Lab"]; const TEACH = ["JS", "AP", "LM", "ER", "BT", "GD", "AN"];

function page(title, periods, days) {
  const classCols = periods.map((p, i) => [p, i]).filter(([p]) => /^\d$/.test(p[0]));
  const head = periods.map(([l, a, b]) => `<th><div class="${/^\d$/.test(l) ? "n" : "r"}">${l}</div><div class="t">${a} - ${b}</div></th>`).join("");
  const rows = ["Mo", "Tu", "We", "Th", "Fr"].map((d, di) => {
    const items = days[di].split(" ").flatMap((x) => x.endsWith("+") ? [[x.slice(0, -1), 2]] : [[x, 1]]);
    let k = 0; const cells = [];
    let cls = 0;
    for (let i = 0; i < periods.length; i++) {
      const isClass = /^\d$/.test(periods[i][0]);
      if (!isClass) { cells.push(`<td></td>`); continue; }
      if (cls > 0) { cls--; continue; }
      const it = items[k++];
      if (!it) { cells.push(`<td></td>`); continue; }
      let span = it[1];
      // A merged cell must not run into a recess column.
      if (span === 2 && !/^\d$/.test(periods[i + 1]?.[0] ?? "")) span = 1;
      cls = span - 1;
      const code = it[0].replace("_", " "); const words = [code];
      cells.push(`<td colspan="${span}"><div class="c">${words.join(" ")}</div><span class="rm">${ROOMS[(di + k) % ROOMS.length]}</span><span class="te">${TEACH[(di * 3 + k) % TEACH.length]}</span></td>`);
    }
    return `<tr><th class="d">${d}</th>${cells.join("")}</tr>`;
  }).join("");
  return `<section><h1>${title}</h1><table><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table><footer><span>Timetable generated:07/12/2026</span><span>Demo · fictional</span></footer></section>`;
}
const css = `@page{size:11in 8.5in;margin:0.15in}body{font-family:Arial,sans-serif;margin:0}section{page-break-after:always;height:8.1in}
h1{text-align:center;font-weight:400;font-size:28px;margin:6px 0}table{border-collapse:collapse;width:100%;table-layout:fixed}
th,td{border:1.3px solid #000;text-align:center;position:relative}thead th{height:44px}.n{font-size:18px}.r{font-size:13px}.t{font-size:8px}
td{height:108px}th.d{font-size:34px;font-weight:400;width:80px}.c{font-size:24px}.rm{position:absolute;left:3px;bottom:2px;font-size:8px}.te{position:absolute;right:3px;bottom:2px;font-size:8px}
footer{display:flex;justify-content:space-between;font-size:8px}`;
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
const p = await browser.newPage();
for (const [name, periods, days] of [["Horarios_Demo_Secundaria.pdf", SEC, SEC_DAYS], ["Horarios_Demo_Preparatoria.pdf", PRE, PRE_DAYS]]) {
  await p.setContent(`<style>${css}</style>${Object.entries(days).map(([t, d]) => page(t, periods, d)).join("")}`);
  await p.pdf({ path: `${OUT}/${name}`, width: "11in", height: "8.5in", printBackground: true });
}
await browser.close();

// Subject names (what the admin fills in) and the concentrado. Students are the fictional demo students.
const subjects = [["Secundaria", "MAT", "Matemáticas"], ["Secundaria", "ENG", "English 9"], ["Secundaria", "ESP", "Español"], ["Secundaria", "HIST", "History"], ["Secundaria", "CHEM", "Chemistry"], ["Secundaria", "INF", "Informática"], ["Secundaria", "Ly C", "Lengua y Comunicación"],
  ["Preparatoria", "PM", "Pensamiento Matemático"], ["Preparatoria", "ITL", "Introduction to Literature"], ["Preparatoria", "CN", "Ciencias Naturales"], ["Preparatoria", "HIST", "Historia"], ["Preparatoria", "LIT", "Literatura"]];
const wb1 = new ExcelJS.Workbook(); const s1 = wb1.addWorksheet("Materias");
s1.addRow(["Nivel", "Grados y grupos", "Abreviatura en el horario", "Nombre completo de la materia"]);
subjects.forEach(([l, c, n]) => s1.addRow([l, "", c, n]));
await wb1.xlsx.writeFile(`${OUT}/Materias_Demo.xlsx`);
const conc = [
  ["Renata", "López", "9th A", "Algebra II", "Matemáticas"],
  ["Renata", "López", "9th A", "English Language Arts", "English 9"],
  ["Tomás", "Pérez", "9th A", "Geometry", "Matemáticas"],
  ["Natalia", "Pérez", "9th B", "Biology", "Chemistry"],
  ["Diego", "Cruz", "10th A", "Pre-Calculus", "Pensamiento Matemático I + II"],
  ["Diego", "Cruz", "10th A", "Biology", "Ciencias Naturales I + II"],
  ["Iker", "García", "10th A", "World History Semester 1", "Historia"],
  ["Sebastián", "Flores", "10th B", "Spanish III", "No quiere sustituir"],
  ["Persona", "Inexistente", "11th A", "Biology", "Literatura"],
  ["Lucía", "Martínez", "10th B", "Economics", "Educación Cívica"],
];
const wb2 = new ExcelJS.Workbook(); const s2 = wb2.addWorksheet("Concentrado");
s2.addRow(["No.", "First Name", "Last Name", "Grade", "Course", "Substituted Class"]);
conc.forEach((r, i) => s2.addRow([i + 1, ...r]));
await wb2.xlsx.writeFile(`${OUT}/Concentrado_Demo.xlsx`);
console.log("samples/timetables ready");
