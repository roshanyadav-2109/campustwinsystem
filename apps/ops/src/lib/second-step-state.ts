import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { serviceClient } from "@/lib/service";
import { isStrong } from "@/lib/strong";
import { claimInfo } from "@/lib/second-step";

export type Methods = { totp: number; passkeys: number; codes: number };

/** Who is signed in for the two-step pages: sends signed-out visitors to the sign-in page. */
export async function stepSession() {
  const { data } = await (await createClient()).auth.getClaims();
  const claims = data?.claims as Record<string, unknown> | undefined;
  const i = claimInfo(claims);
  if (!i.userId) redirect("/login");
  return { claims, strong: await isStrong(claims), ...i };
}

export async function methodsFor(userId: string): Promise<Methods> {
  const { data } = await serviceClient("core").rpc("second_step_methods" as never, { p_user: userId } as never);
  const m = (data ?? {}) as Partial<Methods>;
  return { totp: Number(m.totp ?? 0), passkeys: Number(m.passkeys ?? 0), codes: Number(m.codes ?? 0) };
}
