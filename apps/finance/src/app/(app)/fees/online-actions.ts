"use server";
import { revalidatePath } from "next/cache";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { finService } from "@/lib/bank/service";
import { FIELDS, PROVIDERS } from "@/lib/gateways";
import { testGatewayKeys } from "@/lib/gateway-test";
import type { ActionResult } from "@/components/action-form";

// 0864 (fee merge P2c): gateways, their keys, test, switching online payment on, and stuck online payments. The database checks
// the person's role again (keys: the owner or a Finance Head; stuck payments: the fee office); these checks only give clearer
// messages. Secrets go straight to a security-definer function that writes them to the vault; nothing here reads them back,
// except the connection test, which reads them with the service key on the server and never returns them.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const idOf = (s: string) => (/^\d{1,15}$/.test(s) ? Number(s) : null);
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };
const rs = "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings.";

async function keyCtx() {
  const ctx = await feeCtx("read");
  if (!ctx.hasAny(["owner", "finance_head"])) return { ctx, error: "Only the account owner or a Finance Head can change payment gateways." };
  if (ctx.readOnly) return { ctx, error: rs };
  return { ctx, error: null as string | null };
}
async function call(fn: string, args: Record<string, unknown>) {
  const { ctx, error } = await keyCtx();
  if (error) return { error, data: null as unknown };
  const { data, error: e } = await loose(ctx.db).rpc(fn, { p_org: ctx.org.id, ...args });
  return { error: e ? friendly(e.message) : null, data: data as unknown };
}

export async function addGateway(_: ActionResult, f: FormData): Promise<ActionResult> {
  const provider = str(f, "provider"), mode = str(f, "mode") === "test" ? "test" : "live";
  if (!PROVIDERS.some((p) => p.id === provider)) return { error: "Choose a gateway." };
  const r = await call("fee_gw_add", { p_provider: provider, p_mode: provider === "test" ? "test" : mode, p_label: str(f, "label") || null });
  return r.error ? { error: r.error } : done("Added. Now enter its keys.");
}

export async function saveGatewayKeys(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id")), provider = str(f, "provider");
  const fields = FIELDS[provider];
  if (!id || !fields) return { error: "Unknown gateway." };
  const config: Record<string, string> = {}, secret: Record<string, string> = {};
  for (const x of fields) {
    const v = str(f, x.name);
    if (v && (v.length > 200 || /\s/.test(v))) return { error: `Enter the ${x.label.toLowerCase()} exactly as the gateway shows it.` };
    (x.secret ? secret : config)[x.name] = v;
  }
  const r = await call("fee_gw_save_keys", { p_id: id, p_config: config, p_secret: secret, p_receipt_account: idOf(str(f, "receipt_account")), p_confirm: str(f, "confirm") || null });
  if (r.error) return { error: r.error };
  if (typeof r.data === "string" && r.data.startsWith("pending:")) return done(`Sent for approval (request #${r.data.slice(8)}). After a second person approves it, save the keys again.`);
  return done("Keys saved. They will not be shown again. Now test the connection.");
}

export async function testGateway(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id"));
  const { ctx, error } = await keyCtx();
  if (error) return { error };
  if (!id) return { error: "Unknown gateway." };
  const { data } = await finService().rpc("fee_gw_svc_keys", { p_org: ctx.org.id, p_id: id });
  const row = ((data ?? []) as { provider: string; mode: string; config: Record<string, unknown>; secret: string | null }[])[0];
  if (!row) return { error: "Unknown gateway." };
  let secret: Record<string, string> = {};
  try { secret = row.secret ? JSON.parse(row.secret) : {}; } catch { secret = {}; }
  const config = Object.fromEntries(Object.entries(row.config ?? {}).map(([k, v]) => [k, String(v ?? "")]));
  const missing = (FIELDS[row.provider] ?? []).filter((x) => !x.optional && !(x.secret ? secret[x.name] : config[x.name]));
  if (missing.length) return { error: "Save the keys first." };
  const t = await testGatewayKeys(row.provider, row.mode, { config, secret });
  await loose(ctx.db).rpc("fee_gw_test_result", { p_org: ctx.org.id, p_id: id, p_ok: t.ok });
  revalidatePath("/", "layout");
  return t.ok ? { ok: t.note ?? "The gateway accepted the keys." } : { error: t.error };
}

// Razorpay's webhook secret: Finance makes it (32 random bytes, in the database), saves it in the gateway's vault secret and shows it
// once, to paste into Razorpay's webhook settings (as CampusTwin does). A new one replaces the old: Razorpay must get it too.
export async function makeWebhookSecret(_: { error?: string; secret?: string } | null, f: FormData): Promise<{ error?: string; secret?: string }> {
  const id = idOf(str(f, "id"));
  if (!id) return { error: "Unknown gateway." };
  const r = await call("fee_gw_webhook_secret", { p_id: id, p_new: f.get("fresh") === "1" });
  if (r.error) return { error: r.error };
  if (typeof r.data !== "string" || !r.data) return { error: "The webhook secret could not be made. Try again." };
  revalidatePath("/", "layout");
  return { secret: r.data };
}

export async function activateGateway(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id"));
  const r = await call("fee_gw_activate", { p_id: id });
  return r.error ? { error: r.error } : done(id ? "Online payment is on: families see Pay buttons on their bills in CampusTwin." : "Online payment is off.");
}

export async function removeGateway(_: ActionResult, f: FormData): Promise<ActionResult> {
  const r = await call("fee_gw_remove", { p_id: idOf(str(f, "id")) });
  return r.error ? { error: r.error } : done("Removed, and its keys deleted.");
}

export async function saveGatewayProfile(_: ActionResult, f: FormData): Promise<ActionResult> {
  const p: Record<string, string | boolean> = {};
  for (const k of ["legal_name", "entity_type", "registration_no", "gstin", "contact_name", "contact_phone", "contact_email", "address", "refund_days",
    "hostel_rule", "transport_rule", "extra_terms", "grievance_name"]) p[k] = str(f, k);
  p.admission_refundable = f.get("admission_refundable") === "on";
  if (p.gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(String(p.gstin).toUpperCase())) return { error: "The GSTIN is 15 characters: 2 digits, then letters and digits." };
  if (p.refund_days && !/^\d{1,2}$/.test(String(p.refund_days))) return { error: "Refund days is a number from 1 to 90." };
  const r = await call("gateway_profile_save", { p });
  return r.error ? { error: r.error } : done("Saved.");
}

// stuck online payments (the fee office)
export async function resolveOrder(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("setup");
  if (ctx.readOnly) return { error: rs };
  const note = str(f, "note");
  if (note.length < 3) return { error: "Write what was done (for example: refunded by bank transfer on 2 Dec)." };
  const { error } = await loose(ctx.db).rpc("fee_pay_resolve", { p_org: ctx.org.id, p_order: idOf(str(f, "id")), p_note: note.slice(0, 300) });
  return error ? { error: friendly(error.message) } : done("Marked as resolved.");
}

export async function retryOrder(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("setup");
  if (ctx.readOnly) return { error: rs };
  const { data, error } = await loose(ctx.db).rpc("fee_pay_retry", { p_org: ctx.org.id, p_order: idOf(str(f, "id")) });
  if (error) return { error: friendly(error.message) };
  const d = (data ?? {}) as { ok?: boolean; receipt_no?: string; message?: string };
  return d.ok ? done(d.receipt_no ? `Receipt ${d.receipt_no} made.` : d.message ?? "Recorded.") : { error: d.message ?? "Not recorded." };
}
