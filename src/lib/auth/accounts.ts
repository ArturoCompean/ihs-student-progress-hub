import "server-only";
import { randomInt, randomUUID } from "node:crypto";
import { privilegedSql } from "@/lib/db";
import { authMode } from "./session";

/**
 * Sign-in accounts for students and parents (printed temporary passwords).
 *
 * The auth record lives in Supabase Auth (production, via the Admin API with the service-role key, server only)
 * or in the local auth.users stand-in (development and tests). Passwords are only ever stored hashed. A
 * temporary password is returned once to the administrator who issued it, to print, and is never saved.
 */

// Easy to read aloud and to type from a printed sheet: no 0/O, 1/l/I.
const WORDS = [
  "Sol", "Luna", "Rio", "Mar", "Lago", "Pino", "Roble", "Nube", "Faro", "Valle", "Cielo", "Arena", "Brisa", "Coral", "Delta", "Monte",
  "Norte", "Ruta", "Tigre", "Puma", "Lince", "Halcon", "Oso", "Zorro", "Puente", "Torre", "Plaza", "Jardin", "Bosque", "Cometa", "Volcan", "Isla",
];
const DIGITS = "23456789";

export function generateTempPassword(): string {
  const w = () => WORDS[randomInt(WORDS.length)];
  let digits = "";
  for (let i = 0; i < 4; i++) digits += DIGITS[randomInt(DIGITS.length)];
  return `${w()}-${digits}-${w()}`;
}

/** Login name for students without their own e-mail (they sign in with their student ID). */
export function studentLoginEmail(studentCode: string) {
  const domain = process.env.STUDENT_LOGIN_DOMAIN || "alumnos.ihs-hub.local";
  return `${studentCode.toLowerCase().replace(/[^a-z0-9._-]/g, "-")}@${domain}`;
}

/** Minimum rule for a chosen password: 8+ characters with at least one letter and one digit. */
export function passwordAcceptable(pw: string) {
  return pw.length >= 8 && pw.length <= 72 && /[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(pw) && /\d/.test(pw);
}

function adminApi() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required to create accounts.");
  return async (path: string, method: string, body?: unknown) => {
    const res = await fetch(`${url}/auth/v1/admin${path}`, {
      method,
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`auth_admin_${res.status}`);
    return res.status === 204 ? null : res.json();
  };
}

/** Creates a confirmed sign-in account and returns its id. Throws "email_taken" when the address exists. */
export async function createAuthUser(email: string, password: string, fullName: string): Promise<string> {
  const lower = email.trim().toLowerCase();
  if (authMode() === "supabase") {
    try {
      const u = await adminApi()("/users", "POST", { email: lower, password, email_confirm: true, user_metadata: { full_name: fullName } });
      return (u as { id: string }).id;
    } catch (e) {
      if (String(e).includes("auth_admin_422")) throw new Error("email_taken");
      throw e;
    }
  }
  const sql = privilegedSql();
  const exists = await sql`select 1 from auth.users where lower(email) = ${lower}`;
  if (exists.length) throw new Error("email_taken");
  const id = randomUUID();
  await sql`
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                            created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', ${id}, 'authenticated', 'authenticated', ${lower}, crypt(${password}, gen_salt('bf')), now(),
            ${sql.json({ provider: "email", providers: ["email"] })}, ${sql.json({ full_name: fullName })}, now(), now(), '', '', '', '')`;
  return id;
}

/** Removes accounts created in a step that later failed, so no orphan sign-ins remain. */
export async function deleteAuthUsers(ids: string[]) {
  if (!ids.length) return;
  if (authMode() === "supabase") {
    const api = adminApi();
    for (const id of ids) await api(`/users/${id}`, "DELETE").catch(() => undefined);
    return;
  }
  await privilegedSql()`delete from auth.users where id = any(${ids}::uuid[])`;
}

export async function setAuthPassword(userId: string, password: string) {
  if (authMode() === "supabase") {
    await adminApi()(`/users/${userId}`, "PUT", { password });
    return;
  }
  await privilegedSql()`update auth.users set encrypted_password = crypt(${password}, gen_salt('bf')), updated_at = now() where id = ${userId}`;
}

/** Checks a user's current password without starting a new session. */
export async function verifyPassword(userId: string, password: string): Promise<boolean> {
  if (authMode() === "supabase") {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const [row] = await privilegedSql()`select email from public.profiles where id = ${userId}`;
    if (!row) return false;
    const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: anon, "Content-Type": "application/json" },
      body: JSON.stringify({ email: row.email, password }),
      cache: "no-store",
    });
    return res.ok;
  }
  const rows = await privilegedSql()`select 1 from auth.users where id = ${userId} and encrypted_password = crypt(${password}, encrypted_password)`;
  return rows.length > 0;
}

/** Marks the account as needing a new password at next sign-in (after a temporary one was issued). */
export async function flagTemporaryPassword(userIds: string[]) {
  if (!userIds.length) return;
  await privilegedSql()`update public.profiles set must_change_password = true where id = any(${userIds}::uuid[])`;
}

export async function clearTemporaryPassword(userId: string) {
  await privilegedSql()`update public.profiles set must_change_password = false, password_changed_at = now() where id = ${userId}`;
}
