import { describe, expect, it } from "vitest";
import { looksFractional, nameKey, parseAssignmentStatus, parseDate, parsePercent, similarity, splitName } from "@/lib/import/normalize";
import { applyMapping, checkMapping, guessMapping } from "@/lib/import/mapping";
import { courseCore, matchRows, missingEnrollments, type Catalog } from "@/lib/import/match";

describe("normalize", () => {
  it("parses percents in every provider format", () => {
    expect(parsePercent("85%")).toBe(85);
    expect(parsePercent("85,5")).toBe(85.5);
    expect(parsePercent(0.855, true)).toBe(85.5);
    expect(parsePercent("0.85", true)).toBe(85);
    expect(parsePercent("85%", true)).toBe(85);
    expect(parsePercent("-")).toBeNull();
    expect(parsePercent("N/A")).toBeNull();
    expect(parsePercent("abc")).toBeNaN();
  });
  it("detects fractional columns", () => {
    expect(looksFractional([0.5, "0.75", "", null, 1])).toBe(true);
    expect(looksFractional([50, 75])).toBe(false);
    expect(looksFractional(["85%", "0.5"])).toBe(true);
    expect(looksFractional([0, 1])).toBe(false);
  });
  it("parses US, MX, ISO, text and Excel dates", () => {
    expect(parseDate("12/07/2026")).toBe("2026-12-07");
    expect(parseDate("12/07/2026", "dmy")).toBe("2026-07-12");
    expect(parseDate("25/11/2026")).toBe("2026-11-25"); // day > 12 flips automatically
    expect(parseDate("2026-12-07T10:00:00Z")).toBe("2026-12-07");
    expect(parseDate("Dec 7, 2026")).toBe("2026-12-07");
    expect(parseDate("7 dic 2026")).toBe("2026-12-07");
    expect(parseDate(46363)).toBe("2026-12-07");
    expect(parseDate("Never")).toBeNull();
    expect(parseDate("31/02/2026")).toBe("invalid");
  });
  it("normalises names regardless of order, accents and case", () => {
    expect(nameKey("Pérez López, José")).toBe(nameKey("JOSE PEREZ LOPEZ"));
    expect(splitName("Smith, John")).toEqual({ first: "John", last: "Smith" });
    expect(similarity("Algebra 1", "Algebra I")).toBeGreaterThan(0.6);
    expect(similarity("Biology", "World History")).toBeLessThan(0.3);
  });
  it("maps assignment status text only when present", () => {
    expect(parseAssignmentStatus("Missing")).toBe("pending");
    expect(parseAssignmentStatus("Past Due")).toBe("overdue");
    expect(parseAssignmentStatus("")).toBeNull();
  });
});

describe("mapping", () => {
  it("guesses Keystone, DLX and USPA headers", () => {
    expect(guessMapping(["Student ID", "Student Name", "Course Title", "% Complete", "Current Grade", "Last Activity"])).toMatchObject({
      student_external_id: "Student ID", student_name: "Student Name", course_name: "Course Title", progress_pct: "% Complete",
      grade_pct: "Current Grade", last_activity: "Last Activity",
    });
    const dlx = guessMapping(["Email", "First", "Last", "Course Code", "Progress", "Grade %"]);
    expect(dlx).toMatchObject({ student_email: "Email", student_first_name: "First", student_last_name: "Last", course_code: "Course Code", progress_pct: "Progress", grade_pct: "Grade %" });
    expect(dlx.student_name).toBeUndefined();
    expect(guessMapping(["Student (Last, First)", "Course", "Course Progress", "Missing Assignment", "Due Date"])).toMatchObject({
      student_name: "Student (Last, First)", course_name: "Course", progress_pct: "Course Progress", assignment_title: "Missing Assignment", assignment_due: "Due Date",
    });
  });
  it("requires student, course and a value", () => {
    expect(checkMapping({ course_name: "C", progress_pct: "P" }, ["C", "P"])).toContain("needStudent");
    expect(checkMapping({ student_email: "E", progress_pct: "P" }, ["E", "P"])).toContain("needCourse");
    expect(checkMapping({ student_email: "E", course_name: "C" }, ["E", "C"])).toContain("needValue");
    expect(checkMapping({ student_email: "E", course_name: "C", progress_pct: "X" }, ["E", "C"])).toContain("unknownColumn");
    expect(checkMapping({ student_email: "E", course_name: "C", progress_pct: "P" }, ["E", "C", "P"])).toEqual([]);
  });
  it("normalises rows and never invents missing fields", () => {
    const rows = [
      { E: "ANA@x.mx ", C: "Algebra I", P: "50%", G: "", D: "12/01/2026" },
      { E: "b@x.mx", C: "Algebra I", P: 120, G: "B+", D: "nope" },
      { E: "", C: "", P: "", G: "", D: "" },
    ];
    const out = applyMapping(rows, { student_email: "E", course_name: "C", progress_pct: "P", grade_pct: "G", last_activity: "D" });
    expect(out[0].data).toEqual({ student_email: "ana@x.mx", course_name: "Algebra I", progress_pct: 50, last_activity: "2026-12-01" });
    expect(out[1].issues).toEqual(expect.arrayContaining(["progress_out_of_range", "date_invalid"]));
    expect(out[1].data.grade_letter).toBe("B+");
    expect(out[2].issues).toEqual(["empty_row"]);
  });
});

describe("matching", () => {
  const cat: Catalog = {
    students: [
      { id: "s1", student_code: "IHS-2401", email: "ana@x.mx", first_name: "Ana", last_name: "Pérez" },
      { id: "s2", student_code: "IHS-2402", email: "luis@x.mx", first_name: "Luis", last_name: "García" },
      { id: "s3", student_code: "IHS-2403", email: null, first_name: "Luis", last_name: "García" },
    ],
    courses: [
      { id: "c1", provider_course_code: "KEY-100", name_en: "Algebra I", name_es: "Álgebra I" },
      { id: "c2", provider_course_code: "KEY-101", name_en: "Biology", name_es: "Biología" },
    ],
    enrollments: [
      { id: "e1", student_id: "s1", course_id: "c1", status: "active", start_date: "2026-08-17", target_end_date: "2027-01-29", last_pct: 40, last_date: "2026-12-07" },
      { id: "e2", student_id: "s1", course_id: "c2", status: "active", start_date: "2026-08-17", target_end_date: "2027-01-29", last_pct: null, last_date: null },
      { id: "e3", student_id: "s2", course_id: "c2", status: "active", start_date: "2026-08-17", target_end_date: "2027-01-29", last_pct: 10, last_date: null },
    ],
    studentIdentities: new Map([["name:luis perez", "s2"]]),
    courseIdentities: new Map(),
  };
  const row = (data: object) => ({ data, issues: [] as never[] });

  it("matches by code, email, name (any order) and remembered identity", () => {
    const m = matchRows([
      row({ student_external_id: "ihs-2401", course_code: "KEY-100", progress_pct: 45 }),
      row({ student_email: "ana@x.mx", course_name: "Biología", progress_pct: 10 }),
      row({ student_name: "Pérez Ana", course_name: "algebra i", progress_pct: 45 }),
      row({ student_name: "Luis Perez", course_name: "Biology", progress_pct: 12 }),
    ], cat);
    expect(m.map((r) => [r.student_id, r.course_id, r.enrollment_id])).toEqual([["s1", "c1", "e1"], ["s1", "c2", "e2"], ["s1", "c1", "e1"], ["s2", "c2", "e3"]]);
    expect(m.every((r) => r.issues.length === 0)).toBe(true);
  });
  it("flags unknown, ambiguous, unenrolled, drops and conflicting duplicates", () => {
    const m = matchRows([
      row({ student_name: "Zoe Unknown", course_name: "Algebra I", progress_pct: 5 }),
      row({ student_name: "Luis García", course_name: "Algebra I", progress_pct: 5 }),
      row({ student_email: "luis@x.mx", course_name: "Algebra I", progress_pct: 5 }),
      row({ student_email: "ana@x.mx", course_name: "Algebr I", progress_pct: 5 }),
      row({ student_email: "ana@x.mx", course_code: "KEY-100", progress_pct: 30 }),
      row({ student_email: "ana@x.mx", course_code: "KEY-100", progress_pct: 35 }),
    ], cat);
    expect(m[0].issues).toContain("student_unmatched");
    expect(m[1].issues).toContain("student_ambiguous");
    expect(m[2].issues).toContain("no_enrollment");
    expect(m[3].issues).toContain("course_unmatched");
    expect(m[3].suggestion?.course_id).toBe("c1");
    expect(m[4].issues).toEqual(expect.arrayContaining(["progress_drop", "duplicate"]));
    expect(missingEnrollments(m, cat).map((e) => e.id)).toEqual(["e2", "e3"]);
  });
  it("identical repeats (one row per assignment) are not duplicates", () => {
    const m = matchRows([
      row({ student_email: "ana@x.mx", course_code: "KEY-101", progress_pct: 20, assignment_title: "Quiz 1" }),
      row({ student_email: "ana@x.mx", course_code: "KEY-101", progress_pct: 20, assignment_title: "Lab 2" }),
    ], cat);
    expect(m.flatMap((r) => r.issues)).toEqual([]);
  });
});

describe("real provider formats", () => {
  it("strips provider decorations from course names", () => {
    expect(courseCore("SCI403BD Physics")).toBe("physics");
    expect(courseCore("Pre-Calculus A (v3)")).toBe(courseCore("Pre-Calculus"));
    expect(courseCore("Algebra I A")).toBe("algebra i");
  });
  it("reads names with IDs in parentheses (DLX, Keystone summaries)", () => {
    const out = applyMapping([{ N: "Camhi Arroyave, Paolo (pcamhi0517)", C: "Biology", P: 40.9 }, { N: "Doe, Jane (8719336), Grade 10", C: "Biology", P: 1 }],
      { student_name: "N", course_name: "C", progress_pct: "P" });
    expect(out[0].data).toMatchObject({ student_name: "Paolo Camhi Arroyave", student_external_id: "pcamhi0517" });
    expect(out[1].data).toMatchObject({ student_name: "Jane Doe", student_external_id: "8719336" });
  });
  it("guesses Keystone (Stride), DLX and USPA real headers", () => {
    expect(guessMapping(["STUDENT_IDENTITY_ID", "STUDENT_NAME", "GRADE_LEVEL", "MAIN_COURSE_ID", "COURSE_NAME", "COURSE_GRADE", "COURSE_LETTER_GRADE", "PCT_OF_CRS_COMPLETE",
      "PCT_OF_COURSE_DURATION_CONSUMED", "MOST_RECENT_ASSIGNMENT_IN_COURSE", "MOST_RECENT_ASSIGNMENT_IN_ANY_COURSE", "COURSE_START_DATE"])).toEqual({
      student_external_id: "STUDENT_IDENTITY_ID", student_name: "STUDENT_NAME", course_code: "MAIN_COURSE_ID", course_name: "COURSE_NAME", grade_pct: "COURSE_GRADE",
      grade_letter: "COURSE_LETTER_GRADE", progress_pct: "PCT_OF_CRS_COMPLETE", provider_expected_pct: "PCT_OF_COURSE_DURATION_CONSUMED",
      last_activity: "MOST_RECENT_ASSIGNMENT_IN_COURSE", course_start_date: "COURSE_START_DATE",
    });
    expect(guessMapping(["S.No", "Student Name", "Course", "Total Activities", "Completed Activities", "Missing Activities", "Current Grade", "Final Grade", "Course completion %"])).toEqual({
      student_name: "Student Name", course_name: "Course", activities_total: "Total Activities", activities_completed: "Completed Activities",
      activities_missing: "Missing Activities", grade_pct: "Current Grade", progress_pct: "Course completion %",
    });
    const uspa = guessMapping(["Id", "Grade Level", "Student", "Section", "Curr. Grd.", "Faculty", "Start Date", "End Date", "Status", "Course Grd.", "Final Grade"]);
    expect(uspa).toEqual({ student_name: "Student", course_name: "Section", grade_pct: "Curr. Grd.", course_start_date: "Start Date", course_end_date: "End Date" });
    expect(checkMapping(uspa, ["Student", "Section", "Curr. Grd.", "Start Date", "End Date"])).toEqual([]);
  });
  it("reads USPA's assignment columns: % Course Complete is elapsed time, progress = complete ÷ (complete + pending)", () => {
    const h = ["Id", "Student", "Section", "Curr. Grd.", "% Course Complete", "Days Start", "Days End", "% Assign Complete", "Pending Assign", "Complete Assign",
      "TotalAssignments", "AssignmentsPastDue", "LastAssignmentDate"];
    expect(guessMapping(h).progress_pct).toBeUndefined();
    expect(guessMapping(h)).toMatchObject({ provider_expected_pct: "% Course Complete", activities_pending: "Pending Assign",
      activities_completed: "Complete Assign", activities_total: "TotalAssignments", activities_missing: "AssignmentsPastDue", last_activity: "LastAssignmentDate" });
    // Arturo's rule: completed ÷ (completed + pending).
    const out = applyMapping([{ S: "A, B", C: "Geometry A", D: "27", P: "5", X: "2" }],
      { student_name: "S", course_name: "C", activities_completed: "D", activities_pending: "P", activities_missing: "X" });
    expect(out[0].data).toMatchObject({ progress_pct: 84.38, progress_computed: true, activities_total: 32, activities_missing: 2 });
    expect(checkMapping({ student_name: "S", course_name: "C", activities_completed: "D", activities_pending: "P" }, ["S", "C", "D", "P"])).toEqual([]);
  });
  it("keeps grade-only rows, skips rows without any value, and treats -- / NG as empty", () => {
    const out = applyMapping([{ S: "A, B", C: "Geometry A", G: "96.670000", E: "2/2/2027 12:00:00 AM" }, { S: "A, B", C: "USPA_101", G: "", E: "" }, { S: "A, B", C: "X", G: "--", E: "" }],
      { student_name: "S", course_name: "C", grade_pct: "G", course_end_date: "E" });
    expect(out[0].data).toMatchObject({ grade_pct: 96.67, course_end_date: "2027-02-02" });
    expect(out[0].issues).toEqual([]);
    expect(out[2].issues).toEqual([]);
    const cat: Catalog = { students: [{ id: "s", student_code: "1", email: null, first_name: "B", last_name: "A" }], courses: [], enrollments: [], studentIdentities: new Map(), courseIdentities: new Map() };
    expect(matchRows(out, cat)[1].issues).toEqual(["no_values"]);
  });
});

describe("progress from activity counts", () => {
  it("calculates completed ÷ (completed + missing) when there is no % column", () => {
    const out = applyMapping([{ S: "A, B", C: "Geometry", D: "45", M: "15" }, { S: "A, B", C: "Biology", D: "0", M: "0" }],
      { student_name: "S", course_name: "C", activities_completed: "D", activities_missing: "M" });
    expect(out[0].data).toMatchObject({ progress_pct: 75, progress_computed: true });
    expect(out[1].data.progress_pct).toBeUndefined();
  });
  it("uses completed ÷ total when only the total is given, and never overrides a real % column", () => {
    expect(applyMapping([{ D: "30", T: "120" }], { student_name: "D", course_name: "D", activities_completed: "D", activities_total: "T" })[0].data.progress_pct).toBe(25);
    expect(applyMapping([{ P: "60%", D: "1", M: "1" }], { student_name: "P", course_name: "P", progress_pct: "P", activities_completed: "D", activities_missing: "M" })[0].data)
      .toMatchObject({ progress_pct: 60 });
  });
});

describe("student suggestions never pre-select a wrong person", () => {
  const people = [
    { id: "x", first_name: "Xaviera", last_name: "Torres De La Peña" },
    { id: "r", first_name: "Rainer", last_name: "Vallone" },
    { id: "m", first_name: "Mercedes", last_name: "Kerschner" },
    { id: "a1", first_name: "Ana", last_name: "López" },
    { id: "a2", first_name: "Ana", last_name: "López Ruiz" },
  ];
  it("matches full or truncated names word by word", async () => {
    const { suggestStudent } = await import("../src/lib/import/match");
    expect(suggestStudent("Rainer Anthony Vallone", people)?.id).toBe("r");
    expect(suggestStudent("Kers, Me", people)?.id).toBe("m");
    expect(suggestStudent("Ana López", people)).toBeNull(); // two fit: no guess
    expect(suggestStudent("Juan Pérez", people)).toBeNull();
  });
});

describe("semester parts A and B", () => {
  it("detects the part from Keystone codes and names", async () => {
    const { coursePart } = await import("../src/lib/import/match");
    expect(coursePart("MA307AYNA01")).toBe("A");
    expect(coursePart("MTH307BDE2 Practical Math")).toBe("B");
    expect(coursePart(null, "Biology Part B")).toBe("B");
    expect(coursePart("KEY-103", "Biology")).toBe("");
  });
  it("never matches part B to the part A course", () => {
    const cat: Catalog = {
      students: [{ id: "s", student_code: "1", email: null, first_name: "Ana", last_name: "Ruiz" }],
      courses: [{ id: "a", provider_course_code: "MA307AYNA01", name_en: "MTH307ADE2 Practical Math", name_es: "MTH307ADE2 Practical Math" }],
      enrollments: [], studentIdentities: new Map(), courseIdentities: new Map(),
    };
    const row = (code: string, name: string) => ({ data: { student_external_id: "1", course_code: code, course_name: name, progress_pct: 50 }, issues: [] });
    const [a, b] = matchRows([row("MA307AYNA01", "MTH307ADE2 Practical Math"), row("MA307BYNA01", "MTH307BDE2 Practical Math")], cat);
    expect(a.course_id).toBe("a");
    expect(b.course_id ?? null).toBeNull();
    expect(b.issues).toContain("course_unmatched");
    expect(b.suggestion?.course_id ?? null).toBeNull();
  });
});

describe("semester part vs generic course", () => {
  it("a row with a part still matches a course created without one", () => {
    const cat: Catalog = {
      students: [{ id: "s", student_code: "1", email: null, first_name: "Ana", last_name: "Ruiz" }],
      courses: [{ id: "g", provider_course_code: "USP-108", name_en: "Algebra II", name_es: "Álgebra II" }],
      enrollments: [], studentIdentities: new Map(), courseIdentities: new Map(),
    };
    const [m] = matchRows([{ data: { student_external_id: "1", course_name: "Algebra II A", progress_pct: 10 }, issues: [] }], cat);
    expect(m.course_id).toBe("g");
  });
});
