"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { serviceClient } from "@/lib/service";
import { fr } from "@/lib/time";
import { zohoAccess, zohoAccountIds, zohoPostJournal, type Journal, type ZohoCreds } from "@/lib/accounting";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const done = (ok: string): ActionResult => { revalidatePath("/payroll/accounting"); return { ok }; };
const app = () => ({ id: process.env.ZOHO_CLIENT_ID ?? "", secret: process.env.ZOHO_CLIENT_SECRET ?? "" });

export async function saveAccounting(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const maps: { key: string; ledger: string; code: string }[] = [];
  for (let i = 0; i < 300; i++) {
    const key = str(f, `k${i}`);
    if (!key) { if (i > 80) break; continue; }
    maps.push({ key, ledger: str(f, `l${i}`), code: str(f, `c${i}`) });
  }
  // added lines: a kind and a name (a department, or a pay or statutory code)
  for (let i = 0; i < 6; i++) {
    const kind = str(f, `ek${i}`); const name = str(f, `en${i}`); const ledger = str(f, `el${i}`);
    if (!kind || !name || !ledger) continue;
    const code = name.toUpperCase().replace(/[^A-Z0-9_]/g, "_").slice(0, 30);
    const key = kind === "dept" ? `expense:dept:${name.slice(0, 80)}` : kind === "comp" ? `expense:comp:${code}` : kind === "payable" ? `payable:${code}` : kind === "employer" ? `employer_expense:${code}` : "";
    if (key) maps.push({ key, ledger, code: str(f, `ec${i}`) });
  }
  // the three fixed lines and the defaults
  for (const key of ["expense:default", "net_payable", "bank"]) {
    const n = key.replace(/[^a-z]/g, "");
    if (f.has(`fixed_${n}`)) maps.push({ key, ledger: str(f, `fixed_${n}`), code: str(f, `fixedcode_${n}`) });
  }
  const { error } = await loose(db).rpc("acct_save", {
    p_org: org.id, p_target: str(f, "target"), p_voucher_type: str(f, "voucher_type") || "Journal", p_company: str(f, "company") || null,
    p_cost_centre_by: str(f, "cost_centre_by") || "none", p_create_masters: f.get("create_masters") === "on", p_post_payment: f.get("post_payment") === "on", p_maps: maps,
  });
  return error ? { error: fr(error.message) } : done("Saved.");
}

// Post one entry to the customer's Zoho Books. The database allows one post per run and entry (a second press shows the first journal).
export async function postToZoho(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const run = Number(str(f, "run")); const kind = str(f, "kind") === "payment" ? "payment" : "salary";
  if (!Number.isInteger(run)) return { error: "Choose a run." };
  if (!app().id) return { error: "Zoho Books is not switched on for this installation." };
  const { data: c, error } = await loose(db).rpc("acct_zoho_claim", { p_run: run, p_kind: kind });
  if (error) return { error: fr(error.message) };
  if (c.state === "posted") return done(`Already in Zoho Books (journal ${c.external_id}).`);
  if (c.state === "busy") return { error: "This entry is being sent right now. Check again in a minute." };
  const svc = serviceClient("hr") as any;
  const j = c.journal as Journal;
  try {
    const { data: creds } = await svc.rpc("acct_svc_zoho_creds", { p_org: j.org_id });
    if (!creds) throw new Error("Zoho Books is not connected.");
    const zc: ZohoCreds = { dc: creds.dc, zoho_org_id: creds.zoho_org_id, secrets: creds.secrets };
    const id = await zohoPostJournal(zc, j, app(), fetch, async (access, expires) => {
      await svc.rpc("acct_svc_zoho_store", { p_org: j.org_id, p_refresh: null, p_access: access, p_expires: expires.toISOString(), p_dc: zc.dc, p_zoho_org: zc.zoho_org_id, p_zoho_name: null });
    });
    await svc.rpc("acct_svc_finish", { p_post: c.post_id, p_ok: true, p_external: id, p_error: null });
    return done(`Posted to Zoho Books (journal ${id}).`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Zoho Books did not answer.";
    await svc.rpc("acct_svc_finish", { p_post: c.post_id, p_ok: false, p_external: null, p_error: msg });
    return { error: msg };
  }
}

export async function testZoho(): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data: s } = await loose(db).rpc("acct_get", { p_org: org.id });
  if (!s?.zoho?.connected) return { error: "Connect Zoho Books first." };
  const svc = serviceClient("hr") as any;
  const { data: creds } = await svc.rpc("acct_svc_zoho_creds", { p_org: org.id });
  if (!creds) return { error: "Connect Zoho Books first." };
  const zc: ZohoCreds = { dc: creds.dc, zoho_org_id: creds.zoho_org_id, secrets: creds.secrets };
  try {
    const token = await zohoAccess(zc, app(), fetch, async (access, expires) => {
      await svc.rpc("acct_svc_zoho_store", { p_org: org.id, p_refresh: null, p_access: access, p_expires: expires.toISOString(), p_dc: zc.dc, p_zoho_org: zc.zoho_org_id, p_zoho_name: null });
    });
    const n = Object.keys(await zohoAccountIds(zc, token, fetch)).length;
    await svc.rpc("acct_svc_note_test", { p_org: org.id, p_ok: true });
    revalidatePath("/payroll/accounting");
    return { ok: `Connected. ${n} accounts found in your chart of accounts.` };
  } catch (e) {
    await svc.rpc("acct_svc_note_test", { p_org: org.id, p_ok: false });
    revalidatePath("/payroll/accounting");
    return { error: e instanceof Error ? e.message : "Zoho Books did not answer." };
  }
}

export async function disconnectZoho(): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("acct_zoho_disconnect", { p_org: org.id });
  return error ? { error: fr(error.message) } : done("Zoho Books disconnected.");
}
