"use server";
import { revalidatePath } from "next/cache";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { finService } from "@/lib/bank/service";
import { PAST_API } from "@/lib/gateways";
import { fetchPayments, GatewayError, type Cursor } from "@/lib/gateway-fetch";
import { addToInbox, parseKeys, today, daysAgo } from "@/lib/gateway-sweep";
import type { Sample } from "@/lib/gateway-parse";
import type { ActionResult } from "@/components/action-form";

// 1077: instant recording settings, "Sync now" and "To review". The database checks the person again (owner or Finance Head).
const idOf = (v: unknown) => (/^\d{1,15}$/.test(String(v ?? "")) ? Number(v) : null);

export async function saveHook(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("setup");
  if (ctx.readOnly) return { error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
  const { error } = await loose(ctx.db).rpc("gateway_hook_set", { p_org: ctx.org.id, p_gateway: idOf(f.get("id")), p_post_unmatched: f.get("post_unmatched") === "on", p_email: String(f.get("email") ?? "").slice(0, 200) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}

// one page of the gateway's last days at a time; the button calls again with `next` until it is null
export async function syncStep(gateway: number, cursor: Cursor | null): Promise<{ error?: string; next?: Cursor | null; imported?: number; review?: number }> {
  const ctx = await feeCtx("setup");
  const l = loose(ctx.db);
  const { data: allowed } = await l.rpc("gateway_sync_allowed", { p_org: ctx.org.id, p_gateway: gateway });
  if (!allowed) return { error: "Only the account owner or a Finance Head can sync a gateway." };
  const db = finService();
  const { data: keys } = await db.rpc("fee_gw_svc_keys", { p_org: ctx.org.id, p_id: gateway });
  const row = ((keys ?? []) as { provider: string; mode: string; config: Record<string, unknown>; secret: string | null }[])[0];
  if (!row || !PAST_API[row.provider]) return { error: "This gateway has no payment history to read. Upload its report under Bring in past payments." };
  const { data: hooks } = await l.rpc("gateway_hooks", { p_org: ctx.org.id });
  const email = ((hooks ?? []) as { gateway_id: number; account_email: string | null }[]).find((h) => h.gateway_id === gateway)?.account_email ?? "";
  if (row.provider === "easebuzz" && !email) return { error: "Enter and save the Easebuzz account email first." };
  let samples: Sample[] | undefined;
  if (row.provider === "test") {
    const { data } = await l.from("payer").select("admission_no, name, email, phone").eq("org_id", ctx.org.id).eq("status", "active").neq("admission_no", "ONLINE-UNMATCHED").order("id").limit(3);
    samples = (data ?? []) as Sample[];
  }
  const save = (next: Cursor | null, note: string) => db.rpc("gateway_sweep_save", { p_gateway: gateway, p_cursor: next, p_note: note });
  try {
    const page = await fetchPayments(row.provider, parseKeys(row.config, row.secret), row.mode, daysAgo(row.provider === "cashfree" ? 5 : 2), today(), cursor ?? {}, { email, samples });
    const added = await addToInbox(gateway, page.records, "sync");
    if (!page.next) { await save(null, page.note ?? "Synced"); revalidatePath("/", "layout"); }
    return { next: page.next, imported: added.imported, review: added.review };
  } catch (e) {
    const error = e instanceof GatewayError ? e.message : "The gateway's answer could not be read. Try again shortly.";
    await save(null, error);
    return { error };
  }
}

export async function reviewPayment(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("setup");
  if (ctx.readOnly) return { error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
  const action = String(f.get("do") ?? "");
  const admission = String(f.get("admission") ?? "").trim();
  if (action === "student" && !admission) return { error: "Enter the admission number." };
  const { data, error } = await loose(ctx.db).rpc("gateway_review_act", { p_org: ctx.org.id, p_row: idOf(f.get("id")), p_action: action, p_admission: admission || null });
  if (error) return { error: friendly(error.message) };
  if (String(data).startsWith("Not recorded")) return { error: String(data) };
  revalidatePath("/", "layout");
  return { ok: String(data) };
}

export async function refundNoted(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("setup");
  const { error } = await loose(ctx.db).rpc("gateway_refund_noted", { p_org: ctx.org.id, p_id: idOf(f.get("id")) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: "Done." };
}
