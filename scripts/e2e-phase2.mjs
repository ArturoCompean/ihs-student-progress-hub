// End-to-end check of Phase 2 flows against a running app with the demo seed.
// Usage: node scripts/e2e-phase2.mjs <baseUrl> <johnStudentId> <outDir>
import { chromium } from "playwright-core";
const [base = "http://localhost:3000", john, out = "screenshots"] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
let failures = 0;
const check = (ok, name) => { console.log(ok ? "ok  " : "FAIL", name); if (!ok) failures++; };

async function login(email, { locale = "es", width = 1440, height = 1000 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => { console.log("pageerror", e.message); failures++; });
  await page.goto(`${base}/${locale}/login`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', "Demo1234!");
  await Promise.all([page.waitForURL((u) => !u.pathname.endsWith("/login")), page.click('button[type="submit"]')]);
  return { ctx, page };
}

// ── Admin: student profile editor ──
{
  const { ctx, page } = await login("admin@demo.ihs.school");
  await page.goto(`${base}/es/admin/students/${john}`);
  await page.waitForLoadState("networkidle");
  const blocks = await page.locator("text=ÁLGEBRA II").count() + await page.locator("text=Álgebra II").count();
  check(blocks > 0, "John's profile shows Álgebra II blocks");
  await page.screenshot({ path: `${out}/10-admin-student-schedule.png`, fullPage: true });

  // Add a block in an empty slot: Tuesday 08:00
  await page.getByRole("button", { name: "Martes 08:00" }).click();
  await page.selectOption('select[name="enrollmentId"]', { label: "Historia de EE. UU. · DLX" });
  await page.click('form button[type="submit"]');
  await page.waitForTimeout(1500);
  await page.waitForLoadState("networkidle");
  check((await page.locator("text=Horario guardado").count()) > 0, "new block saved");
  await page.screenshot({ path: `${out}/11-admin-block-added.png`, fullPage: false });

  // Create a conflict: move Monday 09:00 Álgebra II to 13:30–14:30 (overlaps ELA 13:00–14:00)
  const algebra = page.locator("button", { hasText: "Álgebra II" }).first();
  await algebra.click();
  await page.selectOption('select[name="dayOfWeek"]', "1");
  await page.fill('input[name="startsAt"]', "13:30");
  await page.fill('input[name="endsAt"]', "14:30");
  await page.click('form button[type="submit"]');
  await page.waitForTimeout(1500);
  check((await page.locator("text=choca con otro horario").count()) > 0, "overlapping block rejected with message");
  await page.screenshot({ path: `${out}/12-admin-conflict.png`, fullPage: false });
  await ctx.close();
}

// ── Admin: overview + bulk ──
{
  const { ctx, page } = await login("admin@demo.ihs.school");
  await page.goto(`${base}/es/admin/schedules`);
  await page.waitForLoadState("networkidle");
  check((await page.locator("tbody tr").count()) === 24, "schedule overview lists 24 students");
  await page.goto(`${base}/es/admin/schedules/bulk`);
  await page.waitForLoadState("networkidle");
  await page.selectOption("select >> nth=0", { label: "Pre-Calculus · USPA" }).catch(async () => {
    await page.selectOption("select >> nth=0", { label: "Precálculo · USPA" });
  });
  await page.getByRole("button", { name: /Seleccionar todos/ }).click();
  await page.getByRole("button", { name: "Viernes 14:00" }).click();
  await page.getByRole("button", { name: /Aplicar a/ }).click();
  await page.waitForTimeout(2000);
  const applied = await page.locator("text=Listo: se crearon").count();
  const conflict = await page.locator("text=choca con otro horario").count();
  check(applied + conflict > 0, `bulk apply answered (${applied ? "applied" : "conflict reported, nothing applied"})`);
  await page.screenshot({ path: `${out}/13-admin-bulk.png`, fullPage: true });
  await ctx.close();
}

// ── Student and parent views ──
{
  const { ctx, page } = await login("john.smith@demo.ihs.school", { locale: "en" });
  await page.goto(`${base}/en/student/schedule?view=week&date=2026-12-14`);
  await page.waitForLoadState("networkidle");
  check((await page.locator("text=ALGEBRA II").count() + await page.locator("text=Algebra II").count()) > 0, "student week view shows courses");
  await page.screenshot({ path: `${out}/14-student-week-en.png`, fullPage: true });
  const res = await page.request.get(`${base}/api/schedule/${john}/ics?locale=en`);
  const body = await res.text();
  check(res.status() === 200 && body.includes("BEGIN:VCALENDAR") && body.includes("RRULE:FREQ=WEEKLY"), "student downloads own .ics");
  await ctx.close();
}
{
  const { ctx, page } = await login("emily.smith.familia@demo.ihs.school");
  await page.goto(`${base}/es/parent/schedule?view=day&date=2026-12-14`);
  await page.waitForLoadState("networkidle");
  check((await page.locator("text=Learning Hub").count() + await page.locator("text=Biblioteca").count()) > 0, "parent day view shows child's blocks");
  await page.screenshot({ path: `${out}/15-parent-day-es.png`, fullPage: true });
  await page.goto(`${base}/es/print/schedule/${john}?date=2026-12-14`);
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: `${out}/16-print.png`, fullPage: true });
  ctx.close();
}
{
  // A parent must not reach another student's schedule
  const { ctx, page } = await login("emily.smith.familia@demo.ihs.school");
  const other = process.env.OTHER_STUDENT;
  if (other) {
    const res = await page.request.get(`${base}/api/schedule/${other}/ics`);
    check(res.status() === 404, "parent cannot export another student's calendar");
    const p = await page.goto(`${base}/es/print/schedule/${other}`);
    check(p.status() === 404, "parent cannot print another student's schedule");
  }
  await ctx.close();
}

// ── Coordinator: read-only, grouped list ──
{
  const { ctx, page } = await login("direccion@demo.ihs.school");
  check(page.url().endsWith("/es/admin"), "coordinator lands on the dashboard");
  await page.goto(`${base}/es/admin/students?by=course`);
  await page.waitForLoadState("networkidle");
  check((await page.locator("h2").count()) >= 10, "coordinator can group students by course");
  await page.screenshot({ path: `${out}/17-coordinator-grouped.png`, fullPage: false });
  await page.goto(`${base}/es/admin/students/${john}`);
  await page.waitForLoadState("networkidle");
  check((await page.locator("text=Solo lectura").count()) > 0, "coordinator sees read-only profile");
  check((await page.locator('form button[type="submit"]').count()) === 0, "coordinator has no edit forms");
  await page.goto(`${base}/es/admin/schedules/bulk`);
  check(!page.url().includes("/bulk"), "coordinator cannot open bulk changes");
  await ctx.close();
}

await browser.close();
console.log(failures ? `${failures} FAILED` : "ALL E2E CHECKS PASSED");
process.exit(failures ? 1 : 0);
