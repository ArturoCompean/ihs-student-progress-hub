"use server";

import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { getCurrentProfile, roleHome, signIn, signOut } from "@/lib/auth/session";
import { withUser } from "@/lib/db";

const credentials = z.object({
  email: z.string().trim().min(2).max(200),
  password: z.string().min(1).max(200),
  locale: z.enum(["es", "en"]),
});

export type SignInState = { error?: "invalid" | "inactive" | "tooMany" };

export async function signInAction(_prev: SignInState, form: FormData): Promise<SignInState> {
  const parsed = credentials.safeParse({ email: form.get("email"), password: form.get("password"), locale: form.get("locale") });
  if (!parsed.success) return { error: "invalid" };
  const result = await signIn(parsed.data.email, parsed.data.password);
  if (!result.ok) return { error: result.error };
  // Land each person in their own language and role home.
  if (result.profile.must_change_password) return redirect({ href: "/change-password", locale: result.profile.preferred_locale });
  return redirect({ href: roleHome[result.profile.role], locale: result.profile.preferred_locale });
}

export async function signOutAction(form: FormData) {
  const locale = form.get("locale") === "en" ? "en" : "es";
  await signOut();
  redirect({ href: "/login", locale });
}

/** Saves the user's language so their next sign-in opens in it. */
export async function saveLocaleAction(locale: "es" | "en") {
  if (locale !== "es" && locale !== "en") return;
  const profile = await getCurrentProfile();
  if (!profile) return;
  await withUser(profile.id, (tx) => tx`update public.profiles set preferred_locale = ${locale} where id = ${profile.id}`);
}
