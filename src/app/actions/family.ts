"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentProfile } from "@/lib/auth/session";
import { withUser } from "@/lib/db";

export type RequestResult = { ok: true } | { ok: false; error: "invalid" | "forbidden" | "open" | "cooldown" | "failed" };

const schema = z.object({
  studentId: z.string().uuid(),
  enrollmentId: z.string().uuid().nullable(),
  note: z.string().trim().max(300).optional(),
});

/**
 * A student (for themselves) or a parent (for their child) asks the IHS coordinator to update a course's progress.
 * Row-level security only accepts their own student; the database enforces one open request and a cooldown,
 * and notifies the administrators.
 */
export async function requestUpdateAction(input: { studentId: string; enrollmentId: string | null; note?: string }): Promise<RequestResult> {
  const p = schema.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid" };
  const profile = await getCurrentProfile();
  if (!profile || (profile.role !== "student" && profile.role !== "parent") || profile.must_change_password) return { ok: false, error: "forbidden" };
  try {
    await withUser(profile.id, (tx) => tx`
      insert into progress_update_requests (student_id, enrollment_id, requested_by, note)
      values (${p.data.studentId}, ${p.data.enrollmentId}, ${profile.id}, ${p.data.note || null})`);
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.code === "23505") return { ok: false, error: "open" };
    if (err.message?.includes("update_request_cooldown")) return { ok: false, error: "cooldown" };
    if (err.code === "42501" || err.message?.includes("row-level security") || err.message?.includes("does not belong")) return { ok: false, error: "forbidden" };
    console.error("[request]", e);
    return { ok: false, error: "failed" };
  }
  revalidatePath("/[locale]/student", "layout");
  revalidatePath("/[locale]/parent", "layout");
  return { ok: true };
}
