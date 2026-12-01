import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { coreService } from "@/lib/auth/service";
import { isPending, safeNext, type Claims } from "@/lib/auth/gate";
import { AuthFrame } from "@/components/auth-frame";
import { VerifyForm } from "./verify-form";

export const metadata = { title: "Second step" };
export const dynamic = "force-dynamic";

export default async function Verify({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const { data } = await (await createClient()).auth.getClaims();
  const claims = data?.claims as (Claims & { sub?: string }) | undefined;
  if (!claims?.sub) redirect("/login");
  if (!(await isPending(claims))) redirect(next);
  const { data: m } = await coreService().rpc("second_step_methods", { p_user: claims.sub });
  const x = (m ?? {}) as { totp?: number };
  if (!Number(x.totp ?? 0)) redirect("/setup-2step?next=" + encodeURIComponent(next));
  return (
    <AuthFrame title="One more step" sub="Confirm it is you before opening your work.">
      <VerifyForm next={next} totp={Number(x.totp ?? 0)} />
    </AuthFrame>
  );
}
