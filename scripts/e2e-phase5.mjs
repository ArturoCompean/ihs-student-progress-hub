// End-to-end checks for Phase 5 (progress board, alerts, history, requests, assignments, follow-up).
// Usage: node scripts/e2e-phase5.mjs <baseUrl> <outDir>   (fresh demo database: scripts/reset-dev-db.sh)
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
const count = async (page, alert) => Number(await page.locator(`[data-alert="${alert}"] .font-display`).innerText());

const { page } = await login("admin@demo.ihs.school");
await page.goto(`${base}/es/admin/progress`);
check(await page.locator("h1", { hasText: "Progreso" }).isVisible(), "admin opens the progress board");
const risk = await count(page, "at_risk");
check(risk > 0, `at-risk alert counts enrollments (${risk})`);
check(await count(page, "review") === 1, "the seed drop shows as a drop to review");
await page.screenshot({ path: `${out}/40-progress-board.png`, fullPage: true });
await page.click('[data-alert="at_risk"]');
await page.waitForURL(/alert=at_risk/);
const rows = await page.locator('[data-testid="board"] tbody tr').count();
check(rows === risk, `the at-risk filter lists exactly those enrollments (${rows})`);
check(await page.locator('[data-testid="board"] tbody tr:not(:has-text("En riesgo"))').count() === 0, "every listed row is at risk");
await page.goto(`${base}/es/admin/progress?by=course`);
check(await page.locator('[data-testid="board"] h2').count() === 12, "grouping by course gives one section per course");
await page.screenshot({ path: `${out}/41-progress-by-course.png`, fullPage: false });

// History chart on the student page
await page.goto(`${base}/es/admin/students`);
await page.locator('a:has-text("John Smith")').first().click();
await page.waitForSelector('[data-testid="history-cards"]');
check(await page.locator('[data-testid="history-cards"] svg[role="img"]').count() === 4, "John has a progress chart per course");
await page.locator('[data-testid="history-cards"] svg[role="img"]').first().hover({ position: { x: 150, y: 80 } });
check(await page.locator("text=Avance real:").first().isVisible(), "hovering a report shows the tooltip");
await page.locator("#progress").scrollIntoViewIfNeeded();
await page.screenshot({ path: `${out}/42-student-progress-history.png`, fullPage: false });

// Requests
await page.goto(`${base}/es/admin/requests`);
const open = await page.locator('[data-testid="requests"] > li').count();
check(open >= 1, `open update requests listed (${open})`);
await page.screenshot({ path: `${out}/43-requests.png`, fullPage: true });
await page.locator('[data-testid="requests"] input').first().fill("Ya lo actualicé con el reporte del lunes");
await page.locator('button:has-text("Marcar atendida")').first().click();
await page.waitForFunction((n) => document.querySelectorAll('[data-testid="requests"] > li').length === n - 1 || (n === 1 && !document.querySelector('[data-testid="requests"]')), open);
await page.goto(`${base}/es/admin/requests?view=closed`);
check(await page.locator("text=Ya lo actualicé con el reporte del lunes").isVisible(), "answered request moves to closed with the reply");

// Assignments
await page.goto(`${base}/es/admin/assignments`);
const before = await page.locator('[data-testid="assignments"] > li').count();
check(before > 0, `current pending assignments listed (${before})`);
await page.click('button:has-text("Agregar tarea")');
await page.locator('select[name="enrollmentId"]').selectOption({ index: 1 });
await page.fill('input[name="title"]', "Traer guía de estudio firmada");
await page.fill('input[name="dueDate"]', "2026-12-01");
await page.click('button:has-text("Guardar")');
await page.waitForSelector("text=Traer guía de estudio firmada");
check(await page.locator('li:has-text("Traer guía de estudio firmada")').locator("text=Asignada por la escuela").isVisible(), "manual assignment is labelled as set by the school");
// The same task for several students: a grade/group and a provider.
await page.click('button:has-text("Agregar tarea")');
await page.click('[data-testid="assign-mode-many"]');
check(/Elige al menos/.test(await page.locator('[data-testid="assign-count"]').innerText()), "several students: a filter is required");
await page.locator('[data-testid="assign-provider"]').selectOption({ label: "Keystone" });
let countText = "";
for (let i = 1; i <= await page.locator('[data-testid="assign-group"] option').count() - 1; i++) {
  await page.locator('[data-testid="assign-group"]').selectOption({ index: i });
  countText = await page.locator('[data-testid="assign-count"]').innerText();
  if (/^Se asignará a [1-9]/.test(countText)) break;
}
const n = Number((countText.match(/(\d+) curso/) ?? [0, 0])[1]);
check(n > 0, `grade/group + provider matches courses (${countText.trim()})`);
await page.fill('input[name="title"]', "Revisión semanal del grupo");
await page.click('[data-testid="assign-save"]');
await page.waitForSelector('[data-testid="assign-saved"]');
await page.goto(`${base}/es/admin/assignments?q=${encodeURIComponent("Revisión semanal del grupo")}`);
check(await page.locator('li:has-text("Revisión semanal del grupo")').count() === n, `task given to every matching course (${n})`);
await page.goto(`${base}/es/admin/assignments?when=overdue`);
check(await page.locator("text=Traer guía de estudio firmada").isVisible(), "overdue filter includes the past-due assignment");
await page.screenshot({ path: `${out}/44-assignments.png`, fullPage: true });
await page.locator('li:has-text("Traer guía de estudio firmada") button:has-text("Entregada")').click();
await page.waitForSelector("text=Traer guía de estudio firmada", { state: "detached" });
check(true, "marking it turned in removes it from the pending list");

// Follow-up with confidential note
await page.goto(`${base}/es/admin/follow-up`);
await page.click('button:has-text("Nuevo seguimiento")');
await page.locator('select[name="studentId"]').selectOption({ index: 1 });
await page.fill('input[name="reason"]', "Avance muy por debajo de lo esperado");
await page.check('input[name="contactedParents"]');
await page.fill('textarea[name="agreements"]', "Revisión semanal los viernes");
await page.fill('textarea[name="notes"]', "NOTA-CONFIDENCIAL-E2E");
await page.click('form button:has-text("Guardar")');
await page.waitForSelector("text=Avance muy por debajo de lo esperado");
check(await page.locator("text=NOTA-CONFIDENCIAL-E2E").isVisible(), "admin sees the confidential note");
await page.screenshot({ path: `${out}/45-follow-up.png`, fullPage: true });

// Coordinator: read-only, no confidential notes
{
  const { page: cp } = await login("direccion@demo.ihs.school");
  await cp.goto(`${base}/es/admin/progress`);
  check(await cp.locator('[data-testid="board"] tbody tr').count() > 0, "coordinator sees the progress board");
  await cp.goto(`${base}/es/admin/follow-up`);
  check(await cp.locator("text=Avance muy por debajo de lo esperado").isVisible(), "coordinator sees the follow-up record");
  check(await cp.locator("text=NOTA-CONFIDENCIAL-E2E").count() === 0, "coordinator never sees confidential notes");
  check(await cp.locator('button:has-text("Nuevo seguimiento")').count() === 0, "coordinator cannot add follow-ups");
  await cp.goto(`${base}/es/admin/requests`);
  check(await cp.locator('button:has-text("Marcar atendida")').count() === 0, "coordinator cannot answer requests");
}
{
  const { page: tp } = await login("mariana.torres@demo.ihs.school");
  await tp.goto(`${base}/es/admin/progress`);
  check(!tp.url().includes("/admin/progress"), "teacher cannot open the admin progress board");
}
{
  const { page: en } = await login("admin@demo.ihs.school", { locale: "en", width: 390, height: 844 });
  await en.goto(`${base}/en/admin/progress`);
  check(await en.locator("h1", { hasText: "Progress" }).isVisible(), "progress board in English");
  check(!(await en.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), "no horizontal overflow on mobile");
  await en.screenshot({ path: `${out}/46-progress-mobile-en.png`, fullPage: false });
}
await browser.close();
console.log(failures ? `${failures} FAILED` : "ALL E2E CHECKS PASSED");
process.exit(failures ? 1 : 0);
