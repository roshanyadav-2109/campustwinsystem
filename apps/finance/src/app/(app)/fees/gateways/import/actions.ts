"use server";
import { revalidatePath } from "next/cache";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { finService } from "@/lib/bank/service";
import { FIELDS, PAST_API } from "@/lib/gateways";
import { fetchPayments, GatewayError, type Cursor } from "@/lib/gateway-fetch";
import { scrub, type GwRecord, type Sample } from "@/lib/gateway-parse";

// Import past payments (1073). The screen calls these one step at a time: a page fetched or a chunk of a report staged, then the
// confirm in chunks. The database checks the person again (owner or Finance Head). The gateway's keys are read with the service
// key, used on the server and never returned; nothing about them is logged.
type Res = { error?: string; batch?: number; done?: boolean; count?: number };

async function headCtx() {
  const ctx = await feeCtx("setup");
  if (!ctx.hasAny(["owner", "finance_head"])) return { ctx, error: "Only the account owner or a Finance Head can import gateway payments." };
  if (ctx.readOnly) return { ctx, error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
  return { ctx, error: null as string | null };
}
async function call<T>(fn: string, args: Record<string, unknown>): Promise<{ data?: T; error?: string }> {
  const { ctx, error } = await headCtx();
  if (error) return { error };
  const { data, error: e } = await loose(ctx.db).rpc(fn, args);
  return e ? { error: friendly(e.message) } : { data: data as T };
}
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export async function startImport(gateway: number, source: "api" | "csv", from: string | null, to: string | null, file: string | null): Promise<Res> {
  const { ctx, error } = await headCtx();
  if (error) return { error };
  if (source === "api" && (!from || !to || !isDay(from) || !isDay(to))) return { error: "Choose the date range." };
  const r = await call<number>("gateway_import_start", { p_org: ctx.org.id, p_gateway: gateway, p_source: source, p_from: from, p_to: to, p_file: file });
  return r.error ? { error: r.error } : { batch: Number(r.data) };
}

// one page from the gateway into the staging rows
export async function fetchStep(batch: number, email: string): Promise<Res> {
  const { ctx, error } = await headCtx();
  if (error) return { error };
  const l = loose(ctx.db);
  const { data: b } = await l.from("gateway_import").select("id, gateway_id, provider, mode, from_date, to_date, status, cursor").eq("org_id", ctx.org.id).eq("id", batch).maybeSingle();
  if (!b) return { error: "Unknown import." };
  if (b.status !== "fetching") return { done: true };
  if (!PAST_API[b.provider]) return { error: "This gateway cannot list past payments. Upload its report as CSV." };
  const { data: keys } = await finService().rpc("fee_gw_svc_keys", { p_org: ctx.org.id, p_id: b.gateway_id });
  const row = ((keys ?? []) as { provider: string; mode: string; config: Record<string, unknown>; secret: string | null }[])[0];
  if (!row || row.provider !== b.provider) return { error: "The gateway of this import was removed." };
  let secret: Record<string, string> = {};
  try { secret = row.secret ? JSON.parse(row.secret) : {}; } catch { secret = {}; }
  const config = Object.fromEntries(Object.entries(row.config ?? {}).map(([k, v]) => [k, String(v ?? "")]));
  if ((FIELDS[row.provider] ?? []).some((x) => !x.optional && !(x.secret ? secret[x.name] : config[x.name]))) return { error: "Save the gateway keys first." };

  let samples: Sample[] | undefined;
  if (b.provider === "test") {
    // the made-up payments name a few of these books' own students, so the matching can be seen
    const { data } = await l.from("payer").select("admission_no, name, email, phone").eq("org_id", ctx.org.id).eq("status", "active")
      .neq("admission_no", "ONLINE-UNMATCHED").order("id").limit(3);
    samples = (data ?? []) as Sample[];
  }
  let page;
  try { page = await fetchPayments(b.provider, { config, secret }, b.mode, b.from_date, b.to_date, (b.cursor ?? {}) as Cursor, { email: email.trim(), samples }); }
  catch (e) {
    return { error: e instanceof GatewayError ? e.message : "The gateway's answer could not be read. Try again, or upload its report as CSV." };
  }
  const chunks: GwRecord[][] = [];
  for (let i = 0; i < page.records.length; i += 300) chunks.push(page.records.slice(i, i + 300));
  if (!chunks.length) chunks.push([]);
  let count = 0;
  for (let i = 0; i < chunks.length; i++) {
    const last = i === chunks.length - 1;
    const r = await call<number>("gateway_import_stage", { p_batch: batch, p_rows: chunks[i], p_cursor: page.next, p_done: last && !page.next, p_note: page.note ?? null });
    if (r.error) return { error: r.error };
    count = Number(r.data);
  }
  if (!page.next) revalidatePath("/", "layout");
  return { done: !page.next, count };
}

// a chunk of a report the browser has read
export async function stageReport(batch: number, records: GwRecord[], done: boolean): Promise<Res> {
  if (!Array.isArray(records) || records.length > 300) return { error: "Too many rows at once." };
  const clean = records.map((r) => ({ ...r, detail: scrub(r.detail), raw: scrub(r.raw) }));
  const r = await call<number>("gateway_import_stage", { p_batch: batch, p_rows: clean, p_cursor: null, p_done: done, p_note: null });
  if (r.error) return { error: r.error };
  if (done) revalidatePath("/", "layout");
  return { count: Number(r.data), done };
}

export async function commitStep(batch: number, unmatched: boolean, account: number | null, retry: boolean): Promise<{ error?: string; imported?: number; errors?: number; skipped?: number; left?: number }> {
  const r = await call<{ imported: number; errors: number; skipped: number; left: number }>("gateway_import_commit",
    { p_batch: batch, p_unmatched: unmatched, p_account: account, p_limit: 20, p_retry: retry });
  if (r.error) return { error: r.error };
  if (!r.data!.left) revalidatePath("/", "layout");
  return r.data!;
}

export async function cancelGatewayImport(batch: number): Promise<Res> {
  const r = await call("gateway_import_cancel", { p_batch: batch });
  if (r.error) return { error: r.error };
  revalidatePath("/", "layout");
  return { done: true };
}
