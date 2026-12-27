"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";

// Files from an earlier software (1158): what was received, the columns kept on a record, and the remembered matching.
// Every call runs in the person's own session; the database checks the role and the campus.

export async function receivedRows(file: number): Promise<{ headings: string[]; rows: { raw: string[]; note: string | null }[] }> {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const { data: f } = await db.from("kept_file").select("headers").eq("org_id", ctx.org.id).eq("id", file).maybeSingle();
  if (!f) return { headings: [], rows: [] };
  const rows: { raw: string[]; note: string | null }[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data } = await db.from("kept_row").select("raw, note").eq("file_id", file).order("line").range(from, from + 999);
    rows.push(...((data ?? []) as { raw: string[]; note: string | null }[]));
    if ((data ?? []).length < 1000) break;
  }
  return { headings: f.headers as string[], rows };
}

export async function saveDetails(_: { error?: string; ok?: string } | null, f: FormData): Promise<{ error?: string; ok?: string }> {
  const ctx = await getCtx();
  const values: Record<string, string> = {};
  for (const [k, v] of f.entries()) if (/^d-\d+$/.test(k)) values[k.slice(2)] = String(v);
  const kind = String(f.get("kind"));
  const { error } = await loose(ctx.db).rpc("detail_save", { p_org: ctx.org.id, p_kind: kind, p_record: Number(f.get("record")), p_values: values });
  if (error) return { error: friendly(error.message) };
  revalidatePath(kind === "ticket" ? "/tickets/[id]" : "/certificates", "page");
  return { ok: "Saved." };
}

export async function saveMatching(kind: "tickets" | "certificates", map: Record<string, string>): Promise<void> {
  const ctx = await getCtx();
  await loose(ctx.db).rpc("import_map_save", { p_org: ctx.org.id, p_kind: kind, p_map: map });
}
