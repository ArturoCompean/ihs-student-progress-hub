"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentProfile } from "@/lib/auth/session";
import { withUser } from "@/lib/db";
import type { ActionResult } from "./schedule";

const assignSchema = z.object({ teacherId: z.string().uuid(), groupId: z.string().uuid(), subject: z.string().trim().max(80).optional() });

export async function assignGroupAction(_: unknown, form: FormData): Promise<ActionResult> {
  const p = assignSchema.safeParse(Object.fromEntries([...form.entries()].filter(([k, v]) => v !== "" && k !== "locale")));
  if (!p.success) return { ok: false, error: "invalid" };
  const profile = await getCurrentProfile();
  if (profile?.role !== "admin") return { ok: false, error: "forbidden" };
  await withUser(profile.id, (tx) => tx`
    insert into teacher_groups (teacher_id, group_id, regular_subject) values (${p.data.teacherId}, ${p.data.groupId}, ${p.data.subject ?? null})
    on conflict (teacher_id, group_id) do update set regular_subject = excluded.regular_subject`);
  revalidatePath("/[locale]/admin/teachers", "page");
  return { ok: true };
}

export async function removeGroupAction(teacherId: string, groupId: string): Promise<ActionResult> {
  if (!z.string().uuid().safeParse(teacherId).success || !z.string().uuid().safeParse(groupId).success) return { ok: false, error: "invalid" };
  const profile = await getCurrentProfile();
  if (profile?.role !== "admin") return { ok: false, error: "forbidden" };
  await withUser(profile.id, (tx) => tx`delete from teacher_groups where teacher_id = ${teacherId} and group_id = ${groupId}`);
  revalidatePath("/[locale]/admin/teachers", "page");
  return { ok: true };
}
