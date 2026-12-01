import "server-only";
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import type { ActionResult } from "@/components/action-form";

// Small helpers shared by server actions. Actions run in the signed-in person's own database session, so row security
// and the database functions decide what is allowed; checks here only give clearer messages. Actions never call
// redirect(): they return { go } and the browser navigates.
export const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
export const intOrNull = (s: string) => (s && /^\d+$/.test(s) ? Number(s) : null);
export const numOrNull = (s: string) => (s && !Number.isNaN(Number(s)) ? Number(s) : null);
export const done = (ok: string): ActionResult => {
  revalidatePath("/", "layout");
  return { ok };
};

// A database message fit to show: our own raised messages (P0001, short) as they are; anything technical replaced.
export function dbError(e: { message?: string; code?: string } | null | undefined, fallback = "That did not work. Please try again."): string {
  const m = e?.message ?? "";
  if (e?.code === "P0001" && m.length < 400) return m;
  if (/row-level security|permission denied/i.test(m)) return "You do not have access to do that here.";
  return fallback;
}

// The signed-in person, with a loose client for tables the generated types do not know yet.
export async function actor() {
  const ctx = await getOpsCtx();
  return { ...ctx, ldb: loose(ctx.db) };
}
