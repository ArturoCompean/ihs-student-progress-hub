// End-to-end checks for the teacher portal. Usage: node scripts/e2e-phase3.mjs <baseUrl> <outDir> <otherStudentId>
import { chromium } from "playwright-core";
const [base = "http://localhost:3000", out = "screenshots", outsider] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
let failures = 0;
const check = (ok, name) => { console.log(ok ? "ok  " : "FAIL", name); if (!ok) failures++; };
async function login(email, { locale = "es", width = 1440, height = 1000 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => { console.log("pageerror", e.message); failures++; });
  await page.goto(`${base}/${locale}/login`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', "Demo1234!");
  await Promise.all([page.waitForURL((u) => !u.pathname.endsWith("/login")), page.click('button[type="submit"]')]);
  return { ctx, page };
}

{
  const { ctx, page } = await login("mariana.torres@demo.ihs.school");
  check(page.url().endsWith("/es/teacher"), "teacher lands on the teacher portal");
  // Wednesday 2026-12-16: Mariana teaches four classes
  await page.goto(`${base}/es/teacher?date=2026-12-16`);
  await page.waitForLoadState("networkidle");
  const classes = await page.locator("text=/alumnos? (va|van) al Learning Hub/").count();
  check(classes >= 3, `teacher sees each class of the day (${classes})`);
  check((await page.locator("text=Sale al Learning Hub").count()) === classes, "every class splits students who leave vs stay");
  await page.screenshot({ path: `${out}/20-teacher-today.png`, fullPage: true });

  await page.goto(`${base}/es/teacher?date=2026-12-16&time=10:15`);
  await page.waitForLoadState("networkidle");
  check((await page.locator("text=/alumnos? (va|van) al Learning Hub/").count()) === 1, "time filter shows only the class at 10:15");

  await page.goto(`${base}/es/teacher/groups`);
  await page.waitForLoadState("networkidle");
  check((await page.locator("h2").count()) >= 3, "teacher sees own groups");
  check((await page.locator("text=Datos a revisar").count()) === 0 && (await page.locator("text=En riesgo").count()) === 0, "no progress shown while setting is off");
  await page.screenshot({ path: `${out}/21-teacher-groups.png`, fullPage: true });

  await page.goto(`${base}/es/teacher/schedules`);
  await page.waitForLoadState("networkidle");
  check((await page.locator("text=Tu clase").count()) > 0, "group week marks the teacher's classes");
  await page.screenshot({ path: `${out}/22-teacher-group-week.png`, fullPage: true });

  if (outsider) {
    const r = await page.goto(`${base}/es/teacher/students/${outsider}`);
    check(r.status() === 404, "teacher cannot open a student outside their groups");
  }
  await page.goto(`${base}/es/admin/teachers`);
  check(!page.url().includes("/admin"), "teacher cannot open admin pages");
  await ctx.close();
}
{
  const { ctx, page } = await login("mariana.torres@demo.ihs.school", { width: 390, height: 844, locale: "en" });
  await page.goto(`${base}/en/teacher?date=2026-12-16`);
  await page.waitForLoadState("networkidle");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(overflow <= 1, "teacher portal fits a phone screen");
  await page.screenshot({ path: `${out}/23-teacher-mobile-en.png`, fullPage: true });
  await ctx.close();
}
{
  const { ctx, page } = await login("admin@demo.ihs.school");
  await page.goto(`${base}/es/admin/teachers`);
  await page.waitForLoadState("networkidle");
  const before = await page.locator("main li").first().locator("span.rounded-full").count();
  await page.locator("main li").first().locator('input[name="subject"]').fill("Matemáticas");
  await page.locator("main li").first().getByRole("button", { name: "Asignar grupo" }).click();
  await page.waitForTimeout(1500);
  const after = await page.locator("main li").first().locator("span.rounded-full").count();
  check(after === before + 1, "admin assigns a group to a teacher");
  await page.screenshot({ path: `${out}/24-admin-teachers.png`, fullPage: true });
  await ctx.close();
}
await browser.close();
console.log(failures ? `${failures} FAILED` : "ALL E2E CHECKS PASSED");
process.exit(failures ? 1 : 0);
