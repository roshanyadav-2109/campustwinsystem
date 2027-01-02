"use server";
import { after } from "next/server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createAuthClient } from "@/lib/supabase/server";
import { LOCALE_COOKIE, isLocale } from "@/i18n/index";
import { logSignInAttempt } from "@/lib/access-log";
import { APP_COOKIE, APP_LOGIN } from "@/lib/app-host";

export async function signOut() {
  const supabase = await createAuthClient();
  const { data } = await supabase.auth.getClaims().catch(() => ({ data: null }));
  const uid = (data as { claims?: { sub?: string } } | null)?.claims?.sub ?? null;
  await supabase.auth.signOut({ scope: "local" });
  if (uid) { const h = new Headers(await headers()); after(() => logSignInAttempt({ headers: h }, { ok: true, userId: uid, kind: "sign_out" })); }
  redirect((await cookies()).has(APP_COOKIE) ? APP_LOGIN : "/login");
}

export async function setLocale(locale: string) {
  if (!isLocale(locale)) return;
  const store = await cookies();
  store.set(LOCALE_COOKIE, locale, { path: "/", maxAge: 60 * 60 * 24 * 365 });
  // persist to profile too (best-effort; RLS allows self-update)
  const supabase = await createAuthClient();
  const { data } = await supabase.auth.getUser();
  if (data.user) await supabase.from("profile").update({ locale }).eq("id", data.user.id);
}
