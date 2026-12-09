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
  await page.fill('input[name="reportDate"]', "2026-12-09");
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

// ── Keystone (.xlsx with title row) ──
await upload(page, "Keystone", `${S}/keystone_progress_2026-12-09.xlsx`);
check(await page.locator('select[data-field="student_external_id"]').inputValue() === "Student ID", "Keystone: student ID column guessed");
check(await page.locator('select[data-field="progress_pct"]').inputValue() === "% Complete", "Keystone: % complete column guessed");
await page.screenshot({ path: `${out}/31-import-mapping.png`, fullPage: true });
await validate(page);
check(await stat(page, "Requieren atención") === 1, "Keystone: the unknown student needs attention");
check(await stat(page, "Bajadas de avance") >= 1, "Keystone: the progress drop is detected");
check(await page.locator("text=Alumno no encontrado").count() >= 1, "Keystone: unknown student explained");
await page.screenshot({ path: `${out}/32-import-review.png`, fullPage: true });
await page.locator('li[data-status="unmatched"] button:has-text("Ignorar fila")').first().click();
await page.waitForFunction(() => document.querySelectorAll('li[data-status="unmatched"]').length === 0);
const ready = await stat(page, "Listas para guardar");
await commit(page);
check(Number(await page.locator('div:has(> dt:text-is("Avances guardados")) > dd').innerText()) === ready, `Keystone: ${ready} progress records saved`);
await page.screenshot({ path: `${out}/33-import-done.png`, fullPage: true });

// ── Nelson DLX (.csv, fractions, upper-case email) ──
await upload(page, "DLX", `${S}/dlx_weekly_2026-12-09.csv`);
check(await page.locator('select[data-field="student_email"]').inputValue() === "Email", "DLX: email column guessed");
await validate(page);
check(await page.locator("text=El alumno no está inscrito en este curso").count() === 1, "DLX: student not enrolled in the course is flagged");
check(await page.locator("text=/^\\d+(\\.\\d+)?%$/").first().isVisible(), "DLX: 0–1 fractions shown as percents");
await page.locator('li[data-status="unmatched"] button:has-text("Ignorar fila")').first().click();
await page.waitForFunction(() => document.querySelectorAll('li[data-status="unmatched"]').length === 0);
await commit(page);

// ── USPA (.xlsx, "Last, First", misspelled course, one row per missing assignment) ──
await upload(page, "USPA", `${S}/uspa_missing_work_2026-12-09.xlsx`);
check(await page.locator('select[data-field="assignment_title"]').inputValue() === "Missing Assignment", "USPA: assignment column guessed");
await validate(page);
const resolver = page.locator('select[data-resolve="course"]').first();
check(((await resolver.inputValue()) ?? "") !== "", "USPA: misspelled course comes with a suggestion");
await page.screenshot({ path: `${out}/34-import-resolve.png`, fullPage: true });
await page.locator('button:has-text("Vincular")').first().click();
await page.waitForFunction(() => document.querySelectorAll('select[data-resolve="course"]').length === 0);
check(await stat(page, "Requieren atención") === 0, "USPA: linking the course fixes every row of it");
await commit(page);
check(Number(await page.locator('div:has(> dt:text-is("Tareas registradas")) > dd').innerText()) > 0, "USPA: missing assignments recorded");

// ── Same file again → warning; history + drops review ──
await page.goto(`${base}/es/admin/imports`);
await page.locator("label", { hasText: "Keystone" }).first().click();
await page.setInputFiles('[data-testid="report-file"]', `${S}/keystone_progress_2026-12-09.xlsx`);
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
await browser.close();
console.log(failures ? `${failures} FAILED` : "ALL E2E CHECKS PASSED");
process.exit(failures ? 1 : 0);
