import { describe, expect, it } from "vitest";
import { checkRosterColumns, guessRosterColumns, planRoster, readRosterRows, resolveGrade, type Snapshot } from "../src/lib/roster/roster";

const grades = [9, 10, 11, 12].map((n) => ({ id: `g${n}`, name_es: `${n}° grado`, name_en: `${n}th Grade`, sort_order: n }));

describe("roster columns", () => {
  it("guesses student and parent columns in Spanish", () => {
    const c = guessRosterColumns(["Matrícula", "Nombre(s)", "Apellido paterno", "Apellido materno", "Correo del alumno", "Grado", "Grupo",
      "Nombre de la madre", "Correo de la madre", "Teléfono madre", "Nombre del padre", "Correo del padre"]);
    expect(c.fields).toMatchObject({ student_code: "Matrícula", first_name: "Nombre(s)", last_name: "Apellido paterno", last_name_2: "Apellido materno",
      email: "Correo del alumno", grade: "Grado", group: "Grupo" });
    expect(c.parents).toEqual([
      { slot: "madre", relationship: "mother", name: "Nombre de la madre", email: "Correo de la madre", phone: "Teléfono madre" },
      { slot: "padre", relationship: "father", name: "Nombre del padre", email: "Correo del padre" },
    ]);
    expect(checkRosterColumns(c)).toEqual([]);
  });
  it("guesses English headers with a full name and guardians 1/2", () => {
    const c = guessRosterColumns(["Student ID", "Student Name", "Grade", "Section", "Guardian 1 Name", "Guardian 1 Email", "Guardian 2 Email"]);
    expect(c.fields).toMatchObject({ student_code: "Student ID", full_name: "Student Name", grade: "Grade", group: "Section" });
    expect(c.parents.map((p) => p.slot)).toEqual(["tutor1", "tutor2"]);
    expect(checkRosterColumns(guessRosterColumns(["Nombre", "Grupo"]))).toEqual(["needCode", "needName", "needGrade"]);
  });
  it("reads one combined 'madre, padre o tutor' contact as a guardian", () => {
    const c = guessRosterColumns(["Matrícula", "Nombre(s)", "Apellidos", "Correo del alumno", "Grado", "Grupo",
      "Nombre de madre, padre o tutor", "Correo de madre, padre o tutor", "Teléfono de madre, padre o tutor"]);
    expect(c.parents).toEqual([{ slot: "tutor1", relationship: "guardian", name: "Nombre de madre, padre o tutor", email: "Correo de madre, padre o tutor", phone: "Teléfono de madre, padre o tutor" }]);
    const rows = readRosterRows([{ "Matrícula": "A123456", "Nombre(s)": "Ana", Apellidos: "Ruiz", Grado: 8, Grupo: "A", "Nombre de madre, padre o tutor": "Rosa Ruiz",
      "Correo de madre, padre o tutor": "rosa@x.mx", "Teléfono de madre, padre o tutor": 8112345678 }], c);
    expect(rows[0].parents[0]).toMatchObject({ phone: "8112345678", relationship: "guardian", first: "Rosa", last: "Ruiz" });
    const plan = planRoster(rows, { grades, groups: [], students: [], parents: [], profiles: [], links: [] });
    expect(plan.rows[0]).toMatchObject({ action: "create", newGrade: 8, newGroup: "8° grado A" });
    expect(plan.summary.newGrades).toEqual(["8° grado"]);
  });
  it("resolves grades written many ways", () => {
    for (const g of ["10", "10°", "10th", "10th Grade", "10° grado", "Décimo", "sophomore"]) expect(resolveGrade(g, grades)).toBe("g10");
    expect(resolveGrade("Kinder", grades)).toBeNull();
  });
});

describe("roster plan", () => {
  const cols = guessRosterColumns(["Matrícula", "Nombre completo", "Correo", "Grado", "Grupo", "Nombre madre", "Correo madre", "Correo padre"]);
  const snap: Snapshot = {
    grades,
    groups: [{ id: "grp10a", grade_id: "g10", name: "A" }],
    students: [{ id: "s1", profile_id: "p1", student_code: "IHS-1", first_name: "Ana", last_name: "López Ruiz", email: "ana@x.mx", grade_id: "g10", group_id: "grp10a" }],
    parents: [{ id: "par1", profile_id: "pp1", email: "mama@x.mx" }],
    profiles: [{ id: "p1", email: "ana@x.mx", role: "student" }, { id: "pp1", email: "mama@x.mx", role: "parent" }, { id: "t1", email: "maestra@x.mx", role: "teacher" }],
    links: ["par1:s1"],
  };
  const rows = readRosterRows([
    { "Matrícula": "IHS-1", "Nombre completo": "Ana López Ruiz", Correo: "ana@x.mx", Grado: "10", Grupo: "a", "Nombre madre": "Rosa Ruiz", "Correo madre": "mama@x.mx" },
    { "Matrícula": "IHS-2", "Nombre completo": "Beto López Ruiz", Correo: "", Grado: "11°", Grupo: "C", "Correo madre": "MAMA@x.mx", "Correo padre": "papa@x.mx" },
    { "Matrícula": "IHS-3", "Nombre completo": "Caro Díaz", Correo: "maestra@x.mx", Grado: "10", Grupo: "A" },
    { "Matrícula": "IHS-4", "Nombre completo": "Dani", Correo: "no-es-correo", Grado: "Kinder", Grupo: "" },
    { "Matrícula": "IHS-2", "Nombre completo": "Repetido Uno", Correo: "", Grado: "9", Grupo: "" },
  ], cols);
  const { rows: plan, summary } = planRoster(rows, snap);
  it("marks unchanged, new, conflicting and invalid rows", () => {
    expect(plan[0]).toMatchObject({ action: "unchanged", newAccount: false, group_id: "grp10a" });
    expect(plan[1].action).toBe("error"); // duplicate code with row 6
    expect(plan[1].errors).toContain("duplicate_code");
    expect(plan[2].errors).toEqual(["email_in_use"]);
    expect(plan[3].errors).toEqual(expect.arrayContaining(["missing_name", "bad_email", "unknown_grade"]));
    expect(summary).toMatchObject({ rows: 5, unchanged: 1, errors: 4, create: 0 });
  });
  it("links siblings to an existing parent and creates the new parent account once", () => {
    const ok = planRoster(rows.slice(0, 2), snap);
    const beto = ok.rows[1];
    expect(beto).toMatchObject({ action: "create", newAccount: true, newGroup: "11° grado C" });
    expect(beto.parents.map((p) => [p.email, p.parent_id, p.newAccount, p.newLink])).toEqual([["mama@x.mx", "par1", false, true], ["papa@x.mx", null, true, true]]);
    expect(ok.summary).toMatchObject({ create: 1, newAccounts: 2, newParents: 1, newLinks: 2, newGroups: ["11° grado C"] });
  });
  it("detects changes on existing students", () => {
    const r = readRosterRows([{ "Matrícula": "ihs-1", "Nombre completo": "Ana López Ruiz", Correo: "", Grado: "11", Grupo: "" }], cols);
    expect(planRoster(r, snap).rows[0]).toMatchObject({ action: "update", changes: ["grade"], student_id: "s1" });
  });
});
