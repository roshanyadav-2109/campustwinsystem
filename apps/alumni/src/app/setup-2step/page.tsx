import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { coreService } from "@/lib/auth/service";
import { isPending, safeNext, usesPassword, type Claims } from "@/lib/auth/gate";
import { AuthFrame } from "@/components/auth-frame";
import { SetupForm } from "./setup-form";

export const metadata = { title: "Set up 2-step" };
export const dynamic = "force-dynamic";

export default async function Setup({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const { data } = await (await createClient()).auth.getClaims();
  const claims = data?.claims as (Claims & { sub?: string }) | undefined;
  if (!claims?.sub) redirect("/login");
  const pending = await isPending(claims);
  if (!pending && !usesPassword(claims)) redirect(next); // nothing owed (Google / Microsoft)
  // Not redirected once set up: the page stays mounted so the backup codes can be shown (and a password person may add another step).
  const { data: m } = await coreService().rpc("second_step_methods", { p_user: claims.sub });
  const x = (m ?? {}) as { totp?: number; passkeys?: number };
  if (pending && (Number(x.totp ?? 0) || Number(x.passkeys ?? 0))) redirect("/verify-2step?next=" + encodeURIComponent(next));
  return (
    <AuthFrame wide title="Set up your second step" sub="Signing in with a password needs a second step, so a stolen password alone opens nothing. You do this once.">
      <SetupForm next={next} />
    </AuthFrame>
  );
}
