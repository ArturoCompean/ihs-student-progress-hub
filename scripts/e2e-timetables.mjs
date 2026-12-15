// End-to-end checks for group timetables (aSc PDF) + IHS concentrado. Usage: node scripts/e2e-timetables.mjs <baseUrl> <outDir>
// Needs a fresh demo database (scripts/reset-dev-db.sh) and the samples (node scripts/generate-sample-timetables.mjs).
import { chromium } from "playwright-core";
const [base = "http://localhost:3000", out = "screenshots"] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
let failures = 0;
const check = (ok, name) => { console.log(ok ? "ok  " : "FAIL", name); if (!ok) failures++; };
async function login(email, { locale = "es", width = 1440, height = 1000 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => { console.log("pageerror", e.message); failures++; });
  page.on("dialog", (d) => d.accept());
  await page.goto(`${base}/${locale}/login`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', "Demo1234!");
  await Promise.all([page.waitForURL((u) => !u.pathname.endsWith("/login")), page.click('button[type="submit"]')]);
  return { ctx, page };
}
const S = "samples/timetables";
const stat = async (page, k) => Number(await page.locator(`[data-stat="${k}"]`).innerText());

const { page } = await login("admin@demo.ihs.school");
await page.goto(`${base}/es/admin/schedules`);
await Promise.all([page.waitForURL(/timetables/), page.click('[data-testid="open-timetables"]')]);
check(await page.locator("h1", { hasText: "Horarios de grupo" }).isVisible(), "admin opens group timetables");
await page.fill('[data-testid="tt-from"]', "2027-01-11");
await page.fill('[data-testid="tt-to"]', "2027-06-30");

// 1. Timetable PDFs
await page.setInputFiles('[data-testid="tt-file"]', [`${S}/Horarios_Demo_Secundaria.pdf`, `${S}/Horarios_Demo_Preparatoria.pdf`]);
await page.click('[data-testid="tt-preview"]');
await page.waitForSelector('[data-testid="tt-groups"]', { timeout: 30000 });
const groups = await page.locator('[data-testid="tt-groups"] > li').count();
check(groups === 8, `8 groups read from the two PDFs (${groups})`);
check(await page.locator('[data-testid="tt-groups"] >> text=9° A').count() > 0, "3° A secundaria is read as grade 9 A");
check(await page.locator('[data-testid="tt-groups"] >> text=10° A').count() > 0, "1° A preparatoria is read as grade 10 A");
await page.locator('[data-testid="tt-groups"] > li button').first().click();
check(await page.locator('[data-testid="tt-groups"] table td', { hasText: "MAT" }).count() + await page.locator('[data-testid="tt-groups"] table td', { hasText: "PM" }).count() > 0, "a group's timetable can be previewed");
await page.screenshot({ path: `${out}/70-timetable-preview.png`, fullPage: true });
await page.click('[data-testid="tt-save"]');
await page.waitForSelector('[data-testid="tt-done"]', { timeout: 30000 });
check(/8 grupos/.test(await page.locator('[data-testid="tt-done"]').innerText()), "8 group timetables saved");
await page.reload();
check(await page.locator('[data-testid="subjects"] tbody tr').count() > 5, "subject abbreviations are listed to name them");

// 2. Subject names from the filled-in Excel, plus one typed by hand
await page.setInputFiles('[data-testid="subjects-file"]', `${S}/Materias_Demo.xlsx`);
await page.click('[data-testid="subjects-upload"]');
await page.waitForSelector('[data-testid="subjects-msg"]');
check(/nombres guardados/.test(await page.locator('[data-testid="subjects-msg"]').innerText()), "subject names imported from Excel");
const res = await page.request.get(`${base}/api/timetable/subjects`);
check(res.ok() && (res.headers()["content-type"] ?? "").includes("spreadsheet"), "subject list downloads as Excel");

// 3. Concentrado
await page.setInputFiles('[data-testid="conc-file"]', `${S}/Concentrado_Demo.xlsx`);
await page.click('[data-testid="conc-preview"]');
await page.waitForSelector('[data-testid="conc-rows"]', { timeout: 30000 });
const ready = await stat(page, "ready");
check(ready >= 4, `rows ready (${ready})`);
check(await stat(page, "skipped") === 2, "no replacement and other-semester rows are skipped");
check(await page.locator('[data-testid="conc-rows"] >> text=Alumno no encontrado').count() === 1, "unknown student flagged");
check(await page.locator('[data-testid="conc-rows"] >> text=/No encontré la clase en el horario: Educación Cívica/').count() === 1, "unknown class flagged by name");
check(await page.locator('tr[data-status="ready"]', { hasText: "Pensamiento Matemático I + II" }).count() === 1, "\"I + II\" matches the subject in the timetable");
check(await stat(page, "hours") > 0, "weekly hours computed");
await page.screenshot({ path: `${out}/71-concentrado-preview.png`, fullPage: true });
await page.click('[data-testid="conc-save"]');
await page.waitForSelector('[data-testid="conc-done"]', { timeout: 30000 });
const done = await page.locator('[data-testid="conc-done"]').innerText();
check(/bloques creados/.test(done), `blocks created (${done.split("\n")[0]})`);

// Choosing the replaced class from the student's profile (only the classes of the student's own group are offered).
{
  await page.goto(`${base}/es/admin/students`);
  await page.locator('a', { hasText: "Daniela Martínez" }).first().click();
  await page.waitForSelector('[data-testid="replaces"]');
  const sel = page.locator('[data-testid="replaces"]').first();
  const opts = await sel.locator("option").allInnerTexts();
  check(opts.some((o) => o.startsWith("Informática")) && !opts.some((o) => o.startsWith("Pensamiento")), "only the classes of the student's group are offered");
  await sel.selectOption({ label: opts.find((o) => o.startsWith("Informática")) });
  await page.waitForSelector('[data-testid="replace-applied"]', { timeout: 15000 });
  check(/horas? a la semana/.test(await page.locator('[data-testid="replace-applied"]').innerText()), "an IHS course replaces a class chosen in the app");
  await page.reload();
  check((await page.locator('[data-testid="replaces"]').first().locator("option:checked").innerText()).startsWith("Informática"), "the chosen class is remembered");
  await page.locator('[data-testid="replaces"]').first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${out}/73-replaces-in-profile.png`, fullPage: false });
  await page.locator('[data-testid="replaces"]').first().selectOption("");
  await page.waitForSelector('[data-testid="replace-applied"]');
  await page.reload();
  check(await page.locator('[data-testid="replaces"]').first().inputValue() === "", "the replacement can be removed");
}

// Student sees the IHS block instead of the class, and the group's other classes.
{
  const { page: sp } = await login("renata.lopez@demo.ihs.school");
  await sp.goto(`${base}/es/student/schedule?view=week&date=2027-01-13`);
  check(await sp.locator("text=/En lugar de Matemáticas/i").count() > 0, "student week shows the IHS course instead of Matemáticas");
  check(await sp.locator("text=/Clase del grupo/i").count() > 0, "student week shows the group's other classes");
  await sp.screenshot({ path: `${out}/72-student-week-substitution.png`, fullPage: true });
}
// Coordinators cannot open it.
{
  const { page: cp } = await login("direccion@demo.ihs.school");
  await cp.goto(`${base}/es/admin/schedules/timetables`);
  check(!cp.url().includes("/timetables"), "coordinator cannot import timetables");
}
await browser.close();
console.log(failures ? `${failures} FAILED` : "ALL E2E CHECKS PASSED");
process.exit(failures ? 1 : 0);
