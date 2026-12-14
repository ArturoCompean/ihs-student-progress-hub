// End-to-end checks for Phase 6 (roster import, temporary passwords, forced change, student and parent portals, requests).
// Usage: node scripts/e2e-phase6.mjs <baseUrl> <outDir>   (fresh demo database: scripts/reset-dev-db.sh)
import { chromium } from "playwright-core";
const [base = "http://localhost:3000", out = "screenshots"] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
let failures = 0;
const check = (ok, name) => { console.log(ok ? "ok  " : "FAIL", name); if (!ok) failures++; };
async function login(user, password = "Demo1234!", { locale = "es", width = 1440, height = 1000 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => { console.log("pageerror", e.message); failures++; });
  page.on("dialog", (d) => d.accept());
  await page.goto(`${base}/${locale}/login`);
  await page.fill('input[name="email"]', user);
  await page.fill('input[name="password"]', password);
  await Promise.all([page.waitForURL((u) => !u.pathname.endsWith("/login")), page.click('button[type="submit"]')]);
  return { ctx, page };
}
const stat = async (page, k) => Number(await page.locator(`[data-stat="${k}"]`).innerText());

// ── Admin imports the fictional student list ──
const { page: admin } = await login("admin@demo.ihs.school");
await admin.goto(`${base}/es/admin/students`);
await admin.click('[data-testid="import-students"]');
await admin.waitForURL(/students\/import/);
const tpl = await admin.request.get(`${base}/api/roster/template`);
check(tpl.status() === 200 && (tpl.headers()["content-type"] ?? "").includes("spreadsheetml"), "admin downloads the blank template");
await admin.setInputFiles('[data-testid="roster-file"]', "samples/roster/alumnos-ejemplo.xlsx");
await admin.click('[data-testid="roster-preview"]');
await admin.waitForSelector('[data-testid="roster-plan"]');
check(await stat(admin, "create") === 4, "preview: 4 new students");
check(await stat(admin, "unchanged") === 1, "preview: the existing demo student is unchanged");
check(await stat(admin, "error") === 2, "preview: 2 rows with errors (bad grade/e-mail, teacher e-mail as parent)");
check(await stat(admin, "accounts") === 6, "preview: 4 student + 2 parent accounts");
check(await admin.locator('tr[data-code="IHS-2506"]:has-text("no es de padre")').count() === 1, "a teacher's e-mail cannot become a parent account");
check(await admin.locator('tr[data-code="IHS-2504"]:has-text("padre sin correo")').count() === 1, "a parent without e-mail is flagged");
await admin.screenshot({ path: `${out}/60-roster-preview.png`, fullPage: true });
await admin.click('[data-testid="roster-commit"]');
await admin.waitForSelector('[data-testid="roster-done"]');
const cards = admin.locator('[data-testid="credentials"] article');
check(await cards.count() === 6, "6 printable access cards");
const pw = async (login) => (await admin.locator(`article[data-login="${login}"] [data-testid="temp-password"]`).innerText()).trim();
const sofiaPw = await pw("IHS-2501");
const lauraPw = await pw("laura.trevino.familia@demo.ihs.school");
check(/^[A-Za-z]+-\d{4}-[A-Za-z]+$/.test(sofiaPw), "temporary password is easy to type");
check(await admin.locator('article[data-login="laura.trevino.familia@demo.ihs.school"]:has-text("Sofía, Mateo")').count() === 1, "the mother's card lists both children");
check(await admin.locator('article[data-login="emily.smith.familia@demo.ihs.school"]').count() === 0, "existing parent gets no new card");
await admin.emulateMedia({ media: "print" });
await admin.screenshot({ path: `${out}/61-access-cards-print.png`, fullPage: true });
check(await admin.locator("aside").first().isHidden(), "printing shows only the cards");
await admin.emulateMedia({ media: "screen" });

// Same file again: nothing new, no duplicates
await admin.goto(`${base}/es/admin/students/import`);
await admin.setInputFiles('[data-testid="roster-file"]', "samples/roster/alumnos-ejemplo.xlsx");
await admin.click('[data-testid="roster-preview"]');
await admin.waitForSelector('[data-testid="roster-plan"]');
check(await stat(admin, "create") === 0 && await stat(admin, "accounts") === 0, "re-importing the same list creates nothing twice");

// ── New student: signs in with the student ID + temporary password, must change it ──
const { page: sofia } = await login("IHS-2501", sofiaPw);
check(sofia.url().includes("/change-password"), "first sign-in goes to the password change");
await sofia.goto(`${base}/es/student`);
check(sofia.url().includes("/change-password"), "no page is reachable before changing it");
await sofia.screenshot({ path: `${out}/62-first-password.png`, fullPage: true });
await sofia.fill('input[name="current"]', sofiaPw);
await sofia.fill('input[name="next"]', "corto");
await sofia.fill('input[name="confirm"]', "corto");
await sofia.click('button[type="submit"]');
check(await sofia.locator('[role="alert"]').isVisible(), "a weak password is refused");
await sofia.fill('input[name="current"]', sofiaPw);
await sofia.fill('input[name="next"]', "MiClave2027");
await sofia.fill('input[name="confirm"]', "MiClave2027");
await Promise.all([sofia.waitForURL(/\/student$/), sofia.click('button[type="submit"]')]);
check(true, "student lands on her home after choosing a password");
const { page: sofia2 } = await login("sofia.ramirez@demo.ihs.school", "MiClave2027");
check(sofia2.url().endsWith("/es/student"), "the new password works (also with the e-mail)");
const old = await browser.newPage();
await old.goto(`${base}/es/login`);
await old.fill('input[name="email"]', "IHS-2501");
await old.fill('input[name="password"]', sofiaPw);
await old.click('button[type="submit"]');
await old.waitForSelector('[role="alert"]');
check(true, "the temporary password no longer works");

// ── Demo student: my courses, request an update, pending work ──
const { page: john } = await login("john.smith@demo.ihs.school");
await john.goto(`${base}/es/student/courses`);
await john.waitForSelector('[data-testid="history-cards"]');
const firstCourse = john.locator("[data-enrollment]").first();
await firstCourse.locator('[data-testid="request-update"]').click();
await firstCourse.locator("textarea").fill("Ya entregué la unidad 3");
await firstCourse.locator('[data-testid="request-send"]').click();
await firstCourse.locator('[data-testid="request-state"]').waitFor();
check((await firstCourse.locator('[data-testid="request-state"]').innerText()).includes("Solicitud enviada"), "student requests a progress update for one course");
await john.screenshot({ path: `${out}/63-student-courses.png`, fullPage: true });
await john.goto(`${base}/es/student/pending`);
check(await john.locator('[data-testid="pending-list"], [data-testid="no-pending"]').count() === 1, "student sees pending work");
check(await john.locator("text=no inventa tareas").count() === 1, "pending page says only reported work is shown");
await john.screenshot({ path: `${out}/64-student-pending.png`, fullPage: true });

// Admin receives it
await admin.goto(`${base}/es/admin/requests`);
check(await admin.locator("text=Ya entregué la unidad 3").count() === 1, "admin sees the student's request with the note");

// ── Parent: sees only own children ──
const { page: emily } = await login("emily.smith.familia@demo.ihs.school");
check(/\/(es|en)\/parent$/.test(emily.url()), `parent lands on the children page (${emily.url()})`);
const kids = await emily.locator("[data-child]").count();
check(kids === 2, `the existing mother now sees both children (${kids})`);
await emily.screenshot({ path: `${out}/65-parent-children.png`, fullPage: true });
await emily.locator('[data-testid="child-detail"]').first().click();
await emily.waitForSelector('[data-testid="history-cards"]');
check(await emily.locator('[data-testid="request-update"], [data-testid="request-state"]').count() > 0, "parent can request updates for a child");
await emily.screenshot({ path: `${out}/66-parent-child.png`, fullPage: true });
const r = await emily.goto(`${base}/es/parent/children/971f10ea-a4c1-4673-ab30-3842240fd93f`);
check(r.status() === 404, "parent cannot open another family's child");

// New parent logs in with temporary password
const { page: laura } = await login("laura.trevino.familia@demo.ihs.school", lauraPw);
check(laura.url().includes("/change-password"), "new parent must change the temporary password");

// ── Admin: access card + reset ──
await admin.goto(`${base}/es/admin/students`);
await admin.locator('a:has-text("Mateo Ramírez")').first().click();
await admin.waitForSelector('[data-testid="reset-password"]');
check(await admin.locator("text=No ha entrado").count() >= 1, "access card shows who has not signed in yet");
await admin.locator('[data-person="IHS-2502"] [data-testid="reset-password"]').click();
await admin.waitForSelector('[data-testid="credentials"] article');
const newPw = (await admin.locator('[data-testid="temp-password"]').innerText()).trim();
await admin.screenshot({ path: `${out}/67-access-reset.png`, fullPage: true });
const { page: mateo } = await login("IHS-2502", newPw);
check(mateo.url().includes("/change-password"), "a reset password works once and forces a change");

// Roles that must not import
const { page: coord } = await login("direccion@demo.ihs.school");
await coord.goto(`${base}/es/admin/students/import`);
check(!coord.url().includes("/import"), "coordinator cannot open the student import");
const tplCoord = await coord.request.get(`${base}/api/roster/template`);
check(tplCoord.status() === 403, "coordinator cannot download the template");
const { page: teacher } = await login("mariana.torres@demo.ihs.school");
await teacher.goto(`${base}/es/admin/students/import`);
check(!teacher.url().includes("/admin"), "teacher cannot open the student import");

// English + mobile
const { page: en } = await login("emily.smith.familia@demo.ihs.school", "Demo1234!", { locale: "en", width: 390, height: 844 });
await en.goto(`${base}/en/parent`);
check(await en.locator("text=See details").count() >= 1, "parent page in English");
check(await en.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "no horizontal overflow on mobile");
await en.screenshot({ path: `${out}/68-parent-mobile-en.png`, fullPage: true });

await browser.close();
console.log(failures ? `${failures} FAILED` : "ALL E2E CHECKS PASSED");
process.exit(failures ? 1 : 0);
