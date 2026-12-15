import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { parseGroupTitle, readPage, to24h } from "@/lib/timetable/asc-pdf";
import { matchSubjects, parseGradeGroup, planSubstitutions, splitReplaces, type Subject } from "@/lib/timetable/substitutions";

describe("aSc timetable PDF", () => {
  it("maps Mexican grade names to grades 7–12", () => {
    expect(parseGroupTitle("2° A SECUNDARIA")).toEqual({ level: "secundaria", grade: 8, group: "A" });
    expect(parseGroupTitle("3° B PREPARATORIA")).toEqual({ level: "preparatoria", grade: 12, group: "B" });
    expect(parseGroupTitle("2°A PREPARATORIA")).toMatchObject({ grade: 11, group: "A" });
  });
  it("reads afternoon times", () => {
    expect(to24h("2:10")).toBe("14:10");
    expect(to24h("8:10")).toBe("08:10");
  });
  it("reads cells, merged cells and broken words from the grid", () => {
    const it = (s: string, x0: number, y: number, size = 24) => ({ s, x0, x1: x0 + s.length * size * 0.5, y, size });
    const items = [
      it("3° A SECUNDARIA", 300, 30, 28),
      it("1", 170, 70, 14), it("8:10 - 9:00", 160, 85, 6), it("2", 240, 70, 14), it("9:00 - 9:50", 230, 85, 6),
      it("Mo", 40, 140, 34),
      it("HIST", 160, 125), it("ORY", 165, 150), it("26", 105, 175, 8), it("CP", 190, 175, 8),
      it("Tu", 40, 240, 34),
      it("Ly C", 190, 240), it("SL", 105, 275, 8), it("JB", 260, 275, 8),
    ];
    const vert = [100, 220, 290].flatMap((x) => [{ x, top: 100, bottom: 200 }]).concat([100, 290].map((x) => ({ x, top: 200, bottom: 300 })));
    const p = readPage(1, items, vert, [100, 200, 300]);
    expect(p.grade).toBe(9);
    expect(p.cells).toEqual([
      { day: 1, starts_at: "08:10", ends_at: "09:00", code: "HISTORY", room: "26", teacher: "CP" },
      { day: 2, starts_at: "08:10", ends_at: "09:50", code: "Ly C", room: "SL", teacher: "JB" },
    ]);
  });
});

describe("IHS concentrado", () => {
  const subjects: Subject[] = [
    { level: "preparatoria", code: "PM", code_key: "pm", name: "Pensamiento Matemático" },
    { level: "preparatoria", code: "RQ", code_key: "rq", name: "Reacciones Químicas" },
    { level: "preparatoria", code: "ECO", code_key: "eco", name: "Ecosistemas" },
  ];
  it("reads grades like 9th A", () => {
    expect(parseGradeGroup("9th A")).toEqual({ grade: 9, group: "A" });
    expect(parseGradeGroup("10th B")).toEqual({ grade: 10, group: "B" });
  });
  it("splits combined classes", () => {
    expect(splitReplaces("Pensamiento Matemático I + II")).toEqual(["Pensamiento Matemático I", "Pensamiento Matemático II"]);
    expect(matchSubjects("Pensamiento Matemático I + II", subjects).codes).toEqual(["pm"]);
    expect(matchSubjects("Ecosistemas + Reacciones Químicas", subjects).codes.sort()).toEqual(["eco", "rq"]);
    expect(matchSubjects("Educación Cívica", subjects).unknown).toEqual(["Educación Cívica"]);
  });
  it("turns a row into the hours of the replaced class, and shares hours between two courses", () => {
    const sessions = [1, 2, 3, 4].map((day) => ({ group_key: "10|A", day, starts_at: "08:10", ends_at: "09:00", code_key: "pm" }));
    const plan = planSubstitutions([
      { row: 2, first: "Ana", last: "Ruiz", grade: 10, group: "A", course: "Algebra 2", replaces: "Pensamiento Matemático I + II" },
      { row: 3, first: "Ana", last: "Ruiz", grade: 10, group: "A", course: "Geometry", replaces: "Pensamiento Matemático" },
      { row: 4, first: "Ana", last: "Ruiz", grade: 10, group: "A", course: "Biology Semester 1", replaces: "Ecosistemas" },
      { row: 5, first: "Ana", last: "Ruiz", grade: 10, group: "A", course: "Psychology", replaces: "No quiere sustituir" },
    ], {
      students: [{ id: "s", first_name: "Ana", last_name: "Ruiz", grade: 10, group: "A" }],
      enrollments: [{ id: "e1", student_id: "s", course_en: "Algebra II", course_es: "Álgebra II" }, { id: "e2", student_id: "s", course_en: "Geometry", course_es: "Geometría" }],
      subjects, sessions, semester: 2,
    });
    expect(plan.map((p) => p.status)).toEqual(["ready", "ready", "skipped", "skipped"]);
    expect(plan[0].enrollment_id).toBe("e1");
    expect(plan[0].slots.map((s) => s.day)).toEqual([1, 3]);
    expect(plan[1].slots.map((s) => s.day)).toEqual([2, 4]);
    expect(plan[2].issues).toEqual(["other_semester"]);
  });
});
