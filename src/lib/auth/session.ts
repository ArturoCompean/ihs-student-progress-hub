import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { privilegedSql, withUser } from "@/lib/db";
import { createSupabaseServerClient, supabaseConfigured } from "@/lib/supabase/server";

/**
 * Two authentication back-ends with one interface:
 *  - "supabase": Supabase Auth (production). Sessions live in Supabase cookies.
 *  - "local":    for development and automated tests on plain PostgreSQL. Verifies the bcrypt hash in
 *                auth.users and issues a signed, httpOnly session cookie. Disabled in production unless
 *                ALLOW_LOCAL_AUTH=true is set explicitly.
 */
export type Role = "admin" | "coordinator" | "teacher" | "student" | "parent";
export type Profile = { id: string; role: Role; full_name: string; email: string; preferred_locale: "es" | "en"; is_active: boolean; must_change_password: boolean };

const COOKIE = "ihs_session";
const SESSION_HOURS = 8;

export function authMode(): "supabase" | "local" {
  if (supabaseConfigured()) return "supabase";
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_LOCAL_AUTH !== "true") {
    throw new Error("Supabase Auth is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  }
  return "local";
}

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET must be set (32+ characters) for local auth.");
  return new TextEncoder().encode(s);
}

// Simple in-memory throttle: 8 attempts per email per minute.
const attempts = new Map<string, { n: number; at: number }>();
function throttled(email: string) {
  const now = Date.now();
  const a = attempts.get(email);
  if (!a || now - a.at > 60_000) {
    attempts.set(email, { n: 1, at: now });
    return false;
  }
  a.n += 1;
  return a.n > 8;
}

export type SignInResult = { ok: true; profile: Profile } | { ok: false; error: "invalid" | "inactive" | "tooMany" };

/** The e-mail a person signs in with, given what they typed: an e-mail, or a student ID for students. */
async function resolveLogin(login: string): Promise<string> {
  const v = login.trim().toLowerCase();
  if (v.includes("@")) return v;
  const rows = await privilegedSql()`
    select p.email from public.students s join public.profiles p on p.id = s.profile_id
    where lower(s.student_code) = ${v} and p.role = 'student'`;
  return (rows[0]?.email as string | undefined) ?? v;
}

export async function signIn(loginRaw: string, password: string): Promise<SignInResult> {
  const typed = loginRaw.trim().toLowerCase();
  if (throttled(typed)) return { ok: false, error: "tooMany" };
  const email = await resolveLogin(typed);

  let userId: string | null = null;
  if (authMode() === "supabase") {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) return { ok: false, error: "invalid" };
    userId = data.user.id;
  } else {
    const rows = await privilegedSql()`
      select id from auth.users
      where lower(email) = ${email} and encrypted_password = crypt(${password}, encrypted_password)`;
    if (!rows.length) return { ok: false, error: "invalid" };
    userId = rows[0].id as string;
  }

  const profile = await loadProfile(userId);
  if (!profile || !profile.is_active) {
    await signOut();
    return { ok: false, error: "inactive" };
  }
  if (authMode() === "local") {
    const token = await new SignJWT({ sub: userId })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime(`${SESSION_HOURS}h`)
      .sign(secret());
    (await cookies()).set(COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: SESSION_HOURS * 3600,
    });
  }
  return { ok: true, profile };
}

export async function signOut() {
  if (authMode() === "supabase") {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
  }
  (await cookies()).delete(COOKIE);
}

async function currentUserId(): Promise<string | null> {
  if (authMode() === "supabase") {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getUser();
    return data.user?.id ?? null;
  }
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

async function loadProfile(userId: string): Promise<Profile | null> {
  const rows = await withUser(userId, (tx) => tx`
    select id, role, full_name, email, preferred_locale, is_active, must_change_password from public.profiles where id = ${userId}`);
  return (rows[0] as Profile | undefined) ?? null;
}

/** The signed-in, active user's profile, or null. Cached per request. */
export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  const id = await currentUserId();
  if (!id) return null;
  const p = await loadProfile(id);
  return p && p.is_active ? p : null;
});

export const roleHome: Record<Role, string> = {
  admin: "/admin",
  coordinator: "/admin",
  teacher: "/teacher",
  student: "/student",
  parent: "/parent",
};
