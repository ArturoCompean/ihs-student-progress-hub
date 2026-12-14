import "server-only";
import { redirect } from "@/i18n/navigation";
import { getCurrentProfile, roleHome, type Profile, type Role } from "./session";

/** Ensures a signed-in user with one of `roles`; otherwise redirects to login or to their own home. */
export async function requireRole(locale: string, ...roles: Role[]): Promise<Profile> {
  const profile = await getCurrentProfile();
  if (!profile) return redirect({ href: "/login", locale }) as never;
  if (profile.must_change_password) return redirect({ href: "/change-password", locale }) as never;
  if (!roles.includes(profile.role)) return redirect({ href: roleHome[profile.role], locale }) as never;
  return profile;
}
