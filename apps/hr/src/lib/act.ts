import "server-only";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import type { ActionResult } from "@/components/action-form";

// Small helpers shared by the phase 6 server actions. Actions run in the signed-in person's own
// database session, so row security and the database functions decide what is allowed; the
// checks in the actions only give clearer messages. Actions never call redirect(): they return
// { go } and the browser navigates.
export const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
export const intOrNull = (s: string) => (s && /^\d+$/.test(s) ? Number(s) : null);
export const numOrNull = (s: string) => (s && !Number.isNaN(Number(s)) ? Number(s) : null);
export const done = (ok: string): ActionResult => {
  revalidatePath("/", "layout");
  return { ok };
};

// The signed-in person, with a loose client for the phase 6 tables and whether they are HR.
export async function actor() {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const { data } = await db.rpc("can_edit_records", { p_org: ctx.org.id });
  return { ...ctx, ldb: db, isHr: data === true };
}
