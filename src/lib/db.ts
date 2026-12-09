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

function getSql(): Sql {
  if (!globalForDb.__ihsSql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set. See README.md → Configuración.");
    globalForDb.__ihsSql = postgres(url, {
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
