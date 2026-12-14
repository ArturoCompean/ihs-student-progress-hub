"use server";

import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { getCurrentProfile, roleHome } from "@/lib/auth/session";
import { clearTemporaryPassword, passwordAcceptable, setAuthPassword, verifyPassword } from "@/lib/auth/accounts";
import { privilegedSql } from "@/lib/db";

export type ChangePasswordState = { error?: "current" | "weak" | "mismatch" | "same" | "failed" };

const schema = z.object({
  current: z.string().min(1).max(200),
  next: z.string().max(200),
  confirm: z.string().max(200),
  locale: z.enum(["es", "en"]),
});

/** A signed-in user replaces their (temporary) password. The current one is checked again first. */
export async function changePasswordAction(_: ChangePasswordState, form: FormData): Promise<ChangePasswordState> {
  const p = schema.safeParse(Object.fromEntries(form.entries()));
  if (!p.success) return { error: "weak" };
  const profile = await getCurrentProfile();
  if (!profile) return redirect({ href: "/login", locale: p.data.locale });
  const { current, next, confirm } = p.data;
  if (next !== confirm) return { error: "mismatch" };
  if (!passwordAcceptable(next)) return { error: "weak" };
  if (next === current) return { error: "same" };
  if (!(await verifyPassword(profile.id, current))) return { error: "current" };
  try {
    await setAuthPassword(profile.id, next);
    await clearTemporaryPassword(profile.id);
  } catch {
    return { error: "failed" };
  }
  await logAccountEvent(profile.id, "password_changed");
  return redirect({ href: roleHome[profile.role], locale: profile.preferred_locale });
}

async function logAccountEvent(profileId: string, event: "password_changed") {
  await privilegedSql()`insert into public.account_events (profile_id, event, actor_id) values (${profileId}, ${event}, ${profileId})`;
}
