"use server";
import { revalidatePath } from "next/cache";
import { requireIt } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { finService } from "@/lib/bank/service";
import { FIELDS, PROVIDERS } from "@/lib/gateways";
import { testGatewayKeys } from "@/lib/gateway-test";
import type { ActionResult } from "@/components/action-form";

// The IT coordinator's payment gateway setup (0973): add a gateway in test or live mode, its keys, the Razorpay webhook secret,
// a connection test, and removing one no payment came through. The database checks again; the account payments settle into is
// kept as it is, and switching online payment on or off stays with the owner or a Finance Head.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const idOf = (s: string) => (/^\d{1,15}$/.test(s) ? Number(s) : null);
const done = (ok: string): ActionResult => { revalidatePath("/it/gateways"); return { ok }; };

async function call(fn: string, args: Record<string, unknown>) {
  const ctx = await requireIt();
  if (ctx.readOnly) return { ctx, error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings.", data: null as unknown };
  const { data, error } = await loose(ctx.db).rpc(fn, { p_org: ctx.org.id, ...args });
  return { ctx, error: error ? friendly(error.message) : null, data: data as unknown };
}

export async function itAddGateway(_: ActionResult, f: FormData): Promise<ActionResult> {
  const provider = str(f, "provider"), mode = str(f, "mode") === "test" ? "test" : "live";
  if (!PROVIDERS.some((p) => p.id === provider)) return { error: "Choose a gateway." };
  const r = await call("fee_gw_add", { p_provider: provider, p_mode: provider === "test" ? "test" : mode, p_label: str(f, "label") || null });
  return r.error ? { error: r.error } : done("Added. Now enter its keys.");
}

export async function itSaveGatewayKeys(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id")), provider = str(f, "provider");
  const fields = FIELDS[provider];
  if (!id || !fields) return { error: "Unknown gateway." };
  const config: Record<string, string> = {}, secret: Record<string, string> = {};
  for (const x of fields) {
    const v = str(f, x.name);
    if (v && (v.length > 200 || /\s/.test(v))) return { error: `Enter the ${x.label.toLowerCase()} exactly as the gateway shows it.` };
    (x.secret ? secret : config)[x.name] = v;
  }
  const r = await call("fee_gw_save_keys", { p_id: id, p_config: config, p_secret: secret, p_receipt_account: null, p_confirm: str(f, "confirm") || null });
  if (r.error) return { error: r.error };
  if (typeof r.data === "string" && r.data.startsWith("pending:")) return done(`Sent for approval (request #${r.data.slice(8)}). After it is approved, save the keys again.`);
  return done("Keys saved. They will not be shown again. Now test the connection.");
}

export async function itTestGateway(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id"));
  const ctx = await requireIt();
  if (!id) return { error: "Unknown gateway." };
  // the person's own session must see this gateway first (fin.fee_gw_list decides); only then are its keys read on the server
  const { data: list, error } = await loose(ctx.db).rpc("fee_gw_list", { p_org: ctx.org.id });
  if (error || !((list ?? []) as { id: number }[]).some((g) => g.id === id)) return { error: "Unknown gateway." };
  const { data } = await finService().rpc("fee_gw_svc_keys", { p_org: ctx.org.id, p_id: id });
  const row = ((data ?? []) as { provider: string; mode: string; config: Record<string, unknown>; secret: string | null }[])[0];
  if (!row) return { error: "Unknown gateway." };
  let secret: Record<string, string> = {};
  try { secret = row.secret ? JSON.parse(row.secret) : {}; } catch { secret = {}; }
  const config = Object.fromEntries(Object.entries(row.config ?? {}).map(([k, v]) => [k, String(v ?? "")]));
  if ((FIELDS[row.provider] ?? []).some((x) => !x.optional && !(x.secret ? secret[x.name] : config[x.name]))) return { error: "Save the keys first." };
  const t = await testGatewayKeys(row.provider, row.mode, { config, secret });
  await loose(ctx.db).rpc("fee_gw_test_result", { p_org: ctx.org.id, p_id: id, p_ok: t.ok });
  revalidatePath("/it/gateways");
  return t.ok ? { ok: t.note ?? "The gateway accepted the keys." } : { error: t.error };
}

export async function itWebhookSecret(_: { error?: string; secret?: string } | null, f: FormData): Promise<{ error?: string; secret?: string }> {
  const id = idOf(str(f, "id"));
  if (!id) return { error: "Unknown gateway." };
  const r = await call("fee_gw_webhook_secret", { p_id: id, p_new: f.get("fresh") === "1" });
  if (r.error) return { error: r.error };
  if (typeof r.data !== "string" || !r.data) return { error: "The webhook secret could not be made. Try again." };
  revalidatePath("/it/gateways");
  return { secret: r.data };
}

export async function itRemoveGateway(_: ActionResult, f: FormData): Promise<ActionResult> {
  const r = await call("fee_gw_remove", { p_id: idOf(str(f, "id")) });
  return r.error ? { error: r.error } : done("Removed, and its keys deleted.");
}
