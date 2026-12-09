import { redirect } from "@/i18n/navigation";
import { getCurrentProfile, roleHome } from "@/lib/auth/session";

export default async function Index({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const profile = await getCurrentProfile();
  redirect({ href: profile ? roleHome[profile.role] : "/login", locale });
}

export const dynamic = "force-dynamic";
