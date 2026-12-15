import "server-only";
import postgres from "postgres";

/**
 * Server-side PostgreSQL access.
 *
 * Every query that reads school data goes through `withUser`, which runs inside a transaction as the
 * `authenticated` role with the caller's user id in `request.jwt.claim(s)`. That is exactly how Supabase's
 * PostgREST runs queries, so the row-level security policies in supabase/migrations apply to every read
 * and write the app makes. The privileged connection is only used for sign-in checks.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sql = postgres.Sql<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Tx = postgres.TransactionSql<any>;

const globalForDb = globalThis as unknown as { __ihsSql?: Sql };

/**
 * Accepts the connection string as people paste it from Supabase: a password with symbols that were not
 * URL-encoded, or still wrapped in the template's [brackets].
 */
export function normalizeDatabaseUrl(raw: string): string {
  const url = raw.trim().replace(/^["']|["']$/g, "");
  const m = url.match(/^(postgres(?:ql)?:\/\/)([^:/@]+):(.*)@([^@/]+(?::\d+)?\/[^@]*)$/);
  if (!m) return url;
  let pw = m[3];
  if (pw.startsWith("[") && pw.endsWith("]")) pw = pw.slice(1, -1);
  try { pw = decodeURIComponent(pw); } catch { /* raw symbols such as % */ }
  return `${m[1]}${m[2]}:${encodeURIComponent(pw)}@${m[4]}`;
}

function getSql(): Sql {
  if (!globalForDb.__ihsSql) {
    const raw = process.env.DATABASE_URL;
    if (!raw) throw new Error("DATABASE_URL is not set. See README.md → Configuración.");
    const url = normalizeDatabaseUrl(raw);
    const remote = !/@(localhost|127\.0\.0\.1)[:/]/.test(url);
    globalForDb.__ihsSql = postgres(url, {
      ssl: remote && !/sslmode=disable/.test(url) ? "require" : undefined,
      connect_timeout: 15,
      max: Number(process.env.DATABASE_POOL_SIZE ?? 10),
      prepare: false, // required by Supabase's transaction pooler
      types: { numeric: { to: 1700, from: [1700], serialize: String, parse: Number } },
    });
  }
  return globalForDb.__ihsSql!;
}

export async function withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const claims = JSON.stringify({ sub: userId, role: "authenticated" });
  return getSql().begin(async (tx) => {
    await tx`select set_config('request.jwt.claim.sub', ${userId}, true),
                    set_config('request.jwt.claims', ${claims}, true)`;
    await tx`set local role authenticated`;
    return fn(tx);
  }) as Promise<T>;
}

/** Privileged connection. Only for authentication lookups; never for reading school data. */
export function privilegedSql(): Sql {
  return getSql();
}
