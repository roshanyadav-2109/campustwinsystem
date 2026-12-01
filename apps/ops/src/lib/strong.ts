import "server-only";
import { redirect } from "next/navigation";
import { secondStepDone } from "@/lib/second-step";

type Claims = Record<string, unknown> | null | undefined;

/** True when this session may open Operations (see lib/second-step.ts). Used under the proxy as a second, independent check. */
export async function isStrong(claims: Claims): Promise<boolean> {
  return secondStepDone(claims);
}

/** Sends a password session that has not finished its second step to /verify-2step. */
export async function requireStrong(claims: Claims): Promise<void> {
  if (!(await isStrong(claims))) redirect("/verify-2step");
}
