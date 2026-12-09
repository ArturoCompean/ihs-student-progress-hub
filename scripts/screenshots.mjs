// Signs in as each demo role and saves screenshots. Usage: node scripts/screenshots.mjs [baseUrl] [outDir]
import { chromium } from "playwright-core";
const base = process.argv[2] ?? "http://localhost:3000";
const out = process.argv[3] ?? "screenshots";
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const shoot = async (name, email, paths, { locale = "es", dark = false, width = 1440, height = 1000 } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, colorScheme: dark ? "dark" : "light" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${base}/${locale}/login`);
  if (!email) { await page.screenshot({ path: `${out}/${name}.png`, fullPage: true }); await ctx.close(); return errors; }
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', "Demo1234!");
  await Promise.all([page.waitForURL((u) => !u.pathname.endsWith("/login")), page.click('button[type="submit"]')]);
  for (const [i, p] of paths.entries()) {
    if (p) await page.goto(`${base}${p}`);
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: `${out}/${name}${i ? "-" + i : ""}.png`, fullPage: true });
  }
  console.log(name, "→", page.url(), errors.length ? errors : "");
  await ctx.close();
  return errors;
};
await shoot("01-login-es", null, []);
await shoot("02-admin-dashboard-es", "admin@demo.ihs.school", [null]);
await shoot("03-admin-students-es", "admin@demo.ihs.school", ["/es/admin/students?status=at_risk"]);
await shoot("04-admin-dashboard-en-dark", "admin@demo.ihs.school", ["/en/admin"], { locale: "en", dark: true });
await shoot("05-student-john", "john.smith@demo.ihs.school", ["/en/student?date=2026-12-14"], { locale: "en" });
await shoot("06-admin-mobile", "admin@demo.ihs.school", [null], { width: 390, height: 844 });
await shoot("07-teacher-redirect", "mariana.torres@demo.ihs.school", ["/es/admin"]);
await browser.close();
