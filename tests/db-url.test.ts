import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { normalizeDatabaseUrl } = await import("../src/lib/db");
describe("DATABASE_URL as pasted from Supabase", () => {
  it("encodes symbols in the password and drops template brackets", () => {
    expect(normalizeDatabaseUrl("postgresql://postgres.abc:p@ss#1/x@aws-0-us-east-2.pooler.supabase.com:6543/postgres"))
      .toBe("postgresql://postgres.abc:p%40ss%231%2Fx@aws-0-us-east-2.pooler.supabase.com:6543/postgres");
    expect(normalizeDatabaseUrl(" postgresql://postgres.abc:[Secreta99]@h.pooler.supabase.com:6543/postgres "))
      .toBe("postgresql://postgres.abc:Secreta99@h.pooler.supabase.com:6543/postgres");
    expect(normalizeDatabaseUrl("postgres://root:devpass@localhost:5432/ihs_dev")).toBe("postgres://root:devpass@localhost:5432/ihs_dev");
    expect(normalizeDatabaseUrl("postgresql://u:a%40b@h:6543/postgres")).toBe("postgresql://u:a%40b@h:6543/postgres");
  });
});
