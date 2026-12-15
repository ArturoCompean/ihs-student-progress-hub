// End-to-end checks for provider report imports. Usage: node scripts/e2e-phase4.mjs <baseUrl> <outDir>
// Needs a fresh demo database (scripts/reset-dev-db.sh) and the sample files (scripts/generate-sample-reports.mts).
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
const S = "samples/reports";
const stat = async (page, label) => Number(await page.locator(`div:has(> p:text-is("${label}")) > p.font-display`).first().innerText());

async function upload(page, provider, file) {
  await page.goto(`${base}/es/admin/imports`);
  await page.locator("label", { hasText: provider }).first().click();
  await page.fill('input[name="reportDate"]', "2026-12-14");
  await page.setInputFiles('[data-testid="report-file"]', file);
  await Promise.all([page.waitForURL(/\/admin\/imports\/[0-9a-f-]{36}$/), page.click('button:has-text("Subir y continuar")')]);
  await page.waitForSelector('button:has-text("Validar reporte")');
}
async function validate(page) {
  await page.click('button:has-text("Validar reporte")');
  await page.waitForSelector('[data-testid="commit"]');
}
async function commit(page) {
  await page.click('[data-testid="commit"]');
  await page.waitForSelector("text=Importación confirmada");
}

const { page } = await login("admin@demo.ihs.school");
await page.goto(`${base}/es/admin/imports`);
check(await page.locator("h1", { hasText: "Importar reportes" }).isVisible(), "admin opens the imports page");
await page.screenshot({ path: `${out}/30-imports-home.png`, fullPage: true });

// ── Keystone (Stride workbook: six sheets, progress in "Active Courses & Progress") ──
const KEY = `${S}/Progress_Centro Escolar Demo_2026-12-14.xlsx`;
await upload(page, "Keystone", KEY);
check(await page.locator('[data-testid="sheet"]').inputValue() === "Active Courses & Progress", "Keystone: the progress sheet is picked among six");
check(await page.locator('select[data-field="student_external_id"]').inputValue() === "STUDENT_IDENTITY_ID", "Keystone: student ID column guessed");
check(await page.locator('select[data-field="progress_pct"]').inputValue() === "PCT_OF_CRS_COMPLETE", "Keystone: % complete column guessed");
check(await page.locator('select[data-field="provider_expected_pct"]').inputValue() === "PCT_OF_COURSE_DURATION_CONSUMED", "Keystone: provider pace column guessed");
await page.screenshot({ path: `${out}/31-import-mapping.png`, fullPage: true });
await validate(page);
check(await stat(page, "Requieren atención") === 1, "Keystone: the unknown student needs attention");
check(await stat(page, "Bajadas de avance") >= 1, "Keystone: the progress drop is detected");
check(await stat(page, "Ignoradas") >= 1, "Keystone: extension rows without grade are skipped");
await page.screenshot({ path: `${out}/32-import-review.png`, fullPage: true });
await page.locator('li[data-status="unmatched"] button:has-text("Ignorar fila")').first().click();
await page.waitForFunction(() => document.querySelectorAll('li[data-status="unmatched"]').length === 0);
// A matched student can be changed (wrong link), and changed back.
{
  await page.locator('[role="tab"]').first().click();
  const row = page.locator('li[data-status="matched"]').first();
  const rn = await row.getAttribute("data-row");
  const name = async () => (await page.locator(`li[data-row="${rn}"] p.flex span.truncate`).first().innerText()).trim();
  const before = await name();
  const pick = async (fn) => {
    const li = page.locator(`li[data-row="${rn}"]`);
    await li.locator('[data-testid="change-student"]').click();
    const sel = li.locator('select[data-resolve="student"]');
    const opts = await sel.locator("option").evaluateAll((os) => os.map((o) => ({ v: o.value, t: o.textContent })));
    await sel.selectOption(fn(opts).v);
    await li.locator('button:has-text("Vincular")').click();
  };
  const flip = (n) => n.split(" ").reverse().join(", ");
  const label = flip(before);
  await pick((o) => o.find((x) => x.v && !x.t.startsWith(label)));
  await page.waitForFunction(([r, n]) => document.querySelector(`li[data-row="${r}"] p.flex span.truncate`)?.textContent?.trim() !== n, [rn, before]);
  check(await name() !== before, "a matched row's student can be changed");
  await pick((o) => o.find((x) => x.t.startsWith(label)));
  await page.waitForFunction(([r, n]) => document.querySelector(`li[data-row="${r}"] p.flex span.truncate`)?.textContent?.trim() === n, [rn, before]);
  check(await name() === before, "…and changed back");
}
const ready = await stat(page, "Listas para guardar");
await commit(page);
check(Number(await page.locator('div:has(> dt:text-is("Avances guardados")) > dd').innerText()) === ready, `Keystone: ${ready} progress records saved`);
await page.screenshot({ path: `${out}/33-import-done.png`, fullPage: true });

// ── Nelson DLX (legacy .xls, "Last, First (username)", missing activities) ──
await upload(page, "DLX", `${S}/CCG.xls`);
check(await page.locator('select[data-field="activities_missing"]').inputValue() === "Missing Activities", "DLX .xls: missing activities column guessed");
await validate(page);
check(await page.locator("text=/\\d+ actividades faltantes/").count() > 0, "DLX: missing activities shown");
check(await page.locator("text=El alumno no está inscrito en este curso").count() === 1, "DLX: student not enrolled in the course is flagged");
await page.locator('button:has-text("Inscribir en este curso")').click();
await page.waitForFunction(() => document.querySelectorAll('li[data-status="unmatched"]').length === 0);
check(await stat(page, "Requieren atención") === 0, "DLX: enrolling from the report fixes the row");
await commit(page);

// ── USPA (ExportForUpdate: grade only, course sections, orientation rows) ──
await upload(page, "USPA", `${S}/Export.xlsx`);
check(await page.locator('select[data-field="grade_pct"]').inputValue() === "Curr. Grd.", "USPA: current grade column guessed");
check(await page.locator('select[data-field="progress_pct"]').inputValue() === "", "USPA: % Assign Complete is not used; progress is calculated from Complete ÷ (Complete + Pending)");
check(await page.locator('select[data-field="provider_expected_pct"]').inputValue() === "% Course Complete", "USPA: % Course Complete (time elapsed) is the expected pace, not progress");
check(await page.locator('select[data-field="activities_pending"]').inputValue() === "Pending Assign", "USPA: pending assignments column guessed");
await validate(page);
await page.locator('li:has-text("USPA_101") [data-testid="ignore-course"]').first().click();
await page.waitForFunction(() => ![...document.querySelectorAll('li[data-status="unmatched"]')].some((li) => li.textContent.includes("USPA_101")));
check(await stat(page, "Ignoradas") >= 5, "USPA: orientation section ignored in one click");
const resolver = page.locator('select[data-resolve="course"]').first();
check(((await resolver.inputValue()) ?? "") !== "", "USPA: misspelled course comes with a suggestion");
await page.screenshot({ path: `${out}/34-import-resolve.png`, fullPage: true });
await page.locator('button:has-text("Vincular")').first().click();
await page.waitForFunction(() => document.querySelectorAll('select[data-resolve="course"]').length === 0);
check(await stat(page, "Requieren atención") === 1, "USPA: linking the course leaves only the unknown student");
await page.locator('li[data-status="unmatched"] button:has-text("Ignorar fila")').first().click();
await page.waitForFunction(() => document.querySelectorAll('li[data-status="unmatched"]').length === 0);
await commit(page);
check(Number(await page.locator('div:has(> dt:text-is("Avances guardados")) > dd').innerText()) > 0, "USPA: records saved");

// ── Saved links: list and delete a wrong one ──
await page.goto(`${base}/es/admin/imports/links`);
const links = await page.locator('[data-testid="links"] tbody tr').count();
check(links > 0, `saved links are listed (${links})`);
await page.screenshot({ path: `${out}/36-saved-links.png`, fullPage: false });
await page.locator('[data-testid="delete-link"]').first().click();
await page.waitForFunction((n) => document.querySelectorAll('[data-testid="links"] tbody tr').length === n - 1, links);
check(true, "a saved link can be deleted");

// ── Same file again → warning; history + drops review ──
await page.goto(`${base}/es/admin/imports`);
await page.locator("label", { hasText: "Keystone" }).first().click();
await page.setInputFiles('[data-testid="report-file"]', KEY);
await page.click('button:has-text("Subir y continuar")');
check(await page.locator("text=Este archivo ya se importó y confirmó antes.").isVisible({ timeout: 10000 }).catch(() => false) || (await page.waitForSelector("text=Este archivo ya se importó", { timeout: 10000 }).then(() => true).catch(() => false)), "re-uploading the same file is caught");
await page.goto(`${base}/es/admin/imports`);
check(await page.locator('[data-testid="history"] li').count() === 3 + 12, "history keeps the 12 seed reports plus the 3 new ones");
const drops = await page.locator('button:has-text("Aceptar el nuevo avance")').count();
check(drops >= 2, `drops wait for review (${drops})`);
await page.screenshot({ path: `${out}/35-imports-history.png`, fullPage: true });
await page.locator('button:has-text("Rechazar (error del reporte)")').first().click();
await page.waitForFunction((n) => document.querySelectorAll("button").length && [...document.querySelectorAll("button")].filter((b) => b.textContent?.includes("Aceptar el nuevo avance")).length === n - 1, drops);
check(true, "a drop can be rejected");

// ── Access control ──
{
  const { page: tp } = await login("mariana.torres@demo.ihs.school");
  await tp.goto(`${base}/es/admin/imports`);
  check(!tp.url().includes("/admin/imports"), "teacher cannot open imports");
  const id = await page.locator('[data-testid="history"] a').first().getAttribute("href");
  const res = await tp.request.get(`${base}/api/imports/${id.split("/").pop()}/file`);
  check(res.status() === 403, "teacher cannot download provider files");
  const own = await page.request.get(`${base}/api/imports/${id.split("/").pop()}/file`);
  check(own.status() === 200, "admin downloads the original file");
}
{
  const { page: cp } = await login("direccion@demo.ihs.school");
  await cp.goto(`${base}/es/admin/imports`);
  check(!cp.url().includes("/admin/imports"), "coordinator does not upload reports");
}
{
  const { page: en } = await login("admin@demo.ihs.school", { locale: "en", width: 390, height: 844 });
  await en.goto(`${base}/en/admin/imports`);
  check(await en.locator("h1", { hasText: "Import reports" }).isVisible(), "imports page in English");
  const overflow = await en.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check(!overflow, "no horizontal overflow on mobile");
  await en.screenshot({ path: `${out}/36-imports-mobile-en.png`, fullPage: true });
}
{
  // Edit an enrollment's dates and apply them to every course of the same provider.
  const { page: ap } = await login("admin@demo.ihs.school");
  await ap.goto(`${base}/es/admin/students`);
  await ap.locator('a[href*="/admin/students/"]:not([href$="/import"])').first().click();
  await ap.waitForSelector('[data-testid="edit-dates"]');
  await ap.locator('[data-testid="edit-dates"]').first().click();
  const f = ap.locator('[data-testid="dates-form"]');
  await f.locator('input[name="startDate"]').fill("2026-08-24");
  await f.locator('input[name="targetEndDate"]').fill("2027-05-28");
  await f.locator('input[name="scope"][value="provider"]').check();
  await f.locator('[data-testid="save-dates"]').click();
  await ap.waitForSelector('[data-testid="dates-applied"]', { timeout: 15000 });
  const msg = await ap.locator('[data-testid="dates-applied"]').innerText();
  const n = Number((msg.match(/\d+/) ?? ["0"])[0]);
  check(n > 1, `dates applied to all courses of the provider (${msg.trim()})`);
  await ap.screenshot({ path: `${out}/37-edit-dates.png`, fullPage: false });
}
await browser.close();
console.log(failures ? `${failures} FAILED` : "ALL E2E CHECKS PASSED");
process.exit(failures ? 1 : 0);
