"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { namesFromText, type AcxTarget } from "@/lib/acx";
import type { ActionResult } from "@/components/action-form";

// Accounting export settings and ledger mapping (0947). The database decides who may change them (accountant or finance head
// who sees every campus); these only shape the form into the calls. No redirect() (hangs on Workers).

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const on = (f: FormData, k: string) => f.get(k) === "on" || f.get(k) === "1";
const target = (f: FormData): AcxTarget => (str(f, "target") === "zoho" ? "zoho" : "tally");
const done = (ok: string): ActionResult => { revalidatePath("/export", "layout"); return { ok }; };

export async function saveExportSettings(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("acx_setting_save", {
    p_org: org.id,
    p: {
      target: target(f), company: str(f, "company"), campus_cc: on(f, "campus_cc"), cc_category: str(f, "cc_category"),
      zoho_tag: str(f, "zoho_tag"), zoho_status: str(f, "zoho_status") === "published" ? "published" : "draft",
      debtors_by_party: on(f, "debtors_by_party"), creditors_by_party: on(f, "creditors_by_party"),
      fee_bank_ledger: str(f, "fee_bank_ledger"), fee_cash_ledger: str(f, "fee_cash_ledger"),
      fee_income_ledger: str(f, "fee_income_ledger"), fee_refund_ledger: str(f, "fee_refund_ledger"),
    },
  });
  return error ? { error: friendly(error.message) } : done("Export settings saved.");
}

// Every row of the form: a:<account id> and c:<campus id> hold their name ("" removes the mapping).
export async function saveLedgerMap(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const rows: { kind: "account" | "campus"; id: number; name: string }[] = [];
  for (const [k, v] of f.entries()) {
    const m = /^(a|c):(\d+)$/.exec(k);
    if (m) rows.push({ kind: m[1] === "a" ? "account" : "campus", id: Number(m[2]), name: String(v).trim().slice(0, 100) });
  }
  if (!rows.length) return { error: "Nothing to save." };
  const { error } = await loose(db).rpc("acx_map_save", { p_org: org.id, p_target: target(f), p_rows: rows });
  return error ? { error: friendly(error.message) } : done("Mapping saved.");
}

export async function acceptSuggestions(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("acx_accept_suggestions", { p_org: org.id, p_target: target(f) });
  if (error) return { error: friendly(error.message) };
  return done(data ? `${data} account${data === 1 ? "" : "s"} mapped from the suggestions.` : "No suggestions to take.");
}

// Their ledger names, one a line. A chosen file (Tally masters / List of Accounts XML, Zoho chart of accounts CSV) is read in
// the browser into this list (names-upload.tsx), so only the names travel (server actions take at most 1 MB).
export async function saveTheirNames(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const names = namesFromText(str(f, "names"));
  if (!names.length) return { error: "No names found. Paste one name a line, or choose a Tally XML or Zoho CSV file." };
  const { data, error } = await loose(db).rpc("acx_names_save", { p_org: org.id, p_target: target(f), p_names: names, p_replace: !on(f, "add") });
  return error ? { error: friendly(error.message) } : done(`${data} names kept for suggestions.`);
}
