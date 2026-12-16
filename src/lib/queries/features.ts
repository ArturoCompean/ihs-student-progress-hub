import "server-only";
import type { Tx } from "@/lib/db";

let timetables = false;
/**
 * Whether the group-timetable update (migration 0010) has been run on this database. A database installed before it
 * keeps working: pages simply leave out group classes and "replaces" until the update is pasted in.
 * Only a positive answer is cached, so running the update takes effect without a redeploy.
 */
export async function hasTimetables(tx: Tx): Promise<boolean> {
  if (timetables) return true;
  const [r] = await tx<{ ok: boolean }[]>`
    select exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = 'schedule_slots' and column_name = 'replaces_subject') as ok`;
  timetables = !!r?.ok;
  return timetables;
}
