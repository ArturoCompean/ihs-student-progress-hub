import { NextResponse } from "next/server";
import { privilegedSql } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Setup check for whoever deploys the app. Reports only yes/no answers and error codes:
 * never values of variables, connection strings, keys or any school data.
 */
export async function GET() {
  const env = {
    DATABASE_URL: !!process.env.DATABASE_URL,
    NEXT_PUBLIC_SUPABASE_URL: !!process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
    NEXT_PUBLIC_APP_URL: !!process.env.NEXT_PUBLIC_APP_URL,
  };
  const scrub = (m: string) => m.replace(/postgres(ql)?:\/\/\S+/g, "postgres://…").replace(/eyJ[\w.-]+/g, "…").slice(0, 160);
  let database: string = "ok";
  let tables = false;
  let admins = 0;
  try {
    const sql = privilegedSql();
    const [t] = await sql<{ ok: boolean }[]>`select to_regclass('public.profiles') is not null and to_regclass('public.roster_imports') is not null as ok`;
    tables = t.ok;
    if (tables) [{ n: admins }] = await sql<{ n: number }[]>`select count(*)::int as n from public.profiles where role = 'admin' and is_active`;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    database = `error ${err.code ?? ""} ${scrub(err.message ?? "")}`.trim();
  }
  let auth: string = "skipped";
  if (env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    try {
      const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! }, cache: "no-store" });
      auth = r.ok ? "ok" : `error ${r.status}`;
    } catch {
      auth = "error unreachable";
    }
  }
  const ok = Object.entries(env).every(([k, v]) => v || k === "NEXT_PUBLIC_APP_URL") && database === "ok" && tables && admins > 0 && auth === "ok";
  return NextResponse.json({ ok, env, database, tables, admins: admins > 0, auth }, { headers: { "Cache-Control": "no-store" } });
}
