import "server-only";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { isPending } from "@/lib/ledger";
import type { ActionResult } from "@/components/action-form";

// Shared bits of package F's actions (assets, budgets, groups, import). Every action runs as the signed-in person; the
// database functions check roles, locks and approvals again. No redirect() (hangs on Workers): actions return { go }.
export const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
export const idOf = (s: string) => (/^\d{1,15}$/.test(s) ? Number(s) : null);
export const money = (s: string) => {
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) && Math.abs(Math.round(n * 100) - n * 100) < 1e-6 ? Math.round(n * 100) / 100 : NaN;
};
export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
export const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };
export const READ_ONLY = "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings.";

// Run one database function as the person. `ok` may look at the result ('pending:<id>' means a second person must approve).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function rpc(fn: string, args: Record<string, unknown>, ok: string | ((d: any) => string), go?: string): Promise<ActionResult> {
  const ctx = await getCtx();
  if (ctx.readOnly) return { error: READ_ONLY };
  if (!ctx.canWrite) return { error: "You can look at this but not change it." };
  const { data, error } = await loose(ctx.db).rpc(fn, args);
  if (error) return { error: friendly(error.message) };
  if (isPending(data)) return done("Waiting for approval. Ask an approver to approve it, then repeat this.", go);
  return done(typeof ok === "function" ? ok(data) : ok, go);
}
