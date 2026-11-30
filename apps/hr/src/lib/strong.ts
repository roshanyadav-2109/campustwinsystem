import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PROOF_COOKIE, secondStepDone } from "@/lib/second-step";

type Claims = Record<string, unknown> | null | undefined;

/** True when this session may open HR (see lib/second-step.ts). Used under the proxy as a second, independent check. */
export async function isStrong(claims: Claims): Promise<boolean> {
  return secondStepDone(claims, (await cookies()).get(PROOF_COOKIE)?.value);
}

/** Sends a password session that has not finished its second step to /verify-2step. */
export async function requireStrong(claims: Claims): Promise<void> {
  if (!(await isStrong(claims))) redirect("/verify-2step");
}
