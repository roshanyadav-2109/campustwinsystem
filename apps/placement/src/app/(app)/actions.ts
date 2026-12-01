"use server";
import { cookies } from "next/headers";
import { getCtx, ORG_COOKIE } from "@/lib/context";
import type { ActionResult } from "@/components/action-form";

// Package A's shell action. Actions never call redirect() (it hangs on Workers); they return { go } and the browser navigates.
export async function switchOrg(_: ActionResult, form: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = String(form.get("org") ?? "").trim();
  if (!ctx.orgs.some((o) => o.id === id)) return { error: "You cannot open that institution." };
  (await cookies()).set(ORG_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  return { go: "/home" };
}
