"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { friendly } from "@/lib/format";
import { loose } from "@/lib/loose";

// Opening balances for an organisation that starts mid-year. The browser reads the file and sends rows
// in chunks; the database checks every row on its own and saves the good ones.
export type OpeningErrors = { row: number; message: string }[];
type SheetRow = { _row: number; code: string; leave?: Record<string, string> } & Record<string, unknown>;

const NUM_KEYS = ["ytd_gross", "ytd_pf", "ytd_esi", "ytd_pt", "ytd_tds", "prev_employer_income", "prev_employer_tds", "esi_apr_sep", "esi_oct_mar", "gross_oct_mar"] as const;
const MONTH = /^\d{4}-\d{2}-01$/;

function clean(rows: unknown): SheetRow[] | null {
  if (!Array.isArray(rows) || rows.length > 200) return null;
  return rows.map((r) => {
    const src = (r ?? {}) as Record<string, unknown>;
    const o: SheetRow = { _row: Number(src._row) || 0, code: String(src.code ?? "").slice(0, 30) };
    for (const k of NUM_KEYS) {
      const v = src[k];
      if (v !== undefined && v !== null && String(v).trim() !== "") o[k] = String(v).slice(0, 30);
    }
    const lv = src.leave;
    if (lv && typeof lv === "object") {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(lv as Record<string, unknown>).slice(0, 30)) {
        if (v !== undefined && v !== null && String(v).trim() !== "") out[k.slice(0, 10)] = String(v).slice(0, 12);
      }
      if (Object.keys(out).length) o.leave = out;
    }
    return o;
  });
}

export async function checkOpening(asOf: string, rows: unknown): Promise<{ error?: string; rows?: number; ok?: number; errors?: OpeningErrors }> {
  const { db, org } = await getCtx();
  const c = clean(rows);
  if (!c || !MONTH.test(asOf)) return { error: "Choose the first month and send up to 200 rows at a time." };
  const { data, error } = await loose(db).rpc("opening_check", { p_org: org.id, p_as_of: asOf, p_rows: c });
  if (error) return { error: friendly(error.message) };
  return data as { rows: number; ok: number; errors: OpeningErrors };
}

export async function startOpening(file: string, total: number): Promise<{ error?: string; job?: number }> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("opening_start", { p_org: org.id, p_file: String(file).slice(0, 180), p_total: Math.max(0, Math.min(Number(total) || 0, 20000)) });
  return error ? { error: friendly(error.message) } : { job: data as number };
}

export async function openingChunk(job: number, asOf: string, rows: unknown): Promise<{ error?: string; imported?: number; failed?: number; errors?: OpeningErrors }> {
  const { db } = await getCtx();
  const c = clean(rows);
  if (!c || !Number.isInteger(job) || !MONTH.test(asOf)) return { error: "Send up to 200 rows at a time." };
  const { data, error } = await loose(db).rpc("opening_chunk", { p_job: job, p_as_of: asOf, p_rows: c });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/opening");
  return data as { imported: number; failed: number; errors: OpeningErrors };
}

// A second HR Head applies (or throws away) a file another person imported. Nothing counts until then.
export async function decideOpening(formData: FormData): Promise<void> {
  const { db } = await getCtx();
  const job = Number(formData.get("job"));
  const apply = formData.get("decision") === "apply";
  if (!Number.isInteger(job)) return;
  const { error } = await loose(db).rpc("opening_decide", { p_job: job, p_apply: apply });
  if (error) throw new Error(friendly(error.message));
  revalidatePath("/opening");
}
