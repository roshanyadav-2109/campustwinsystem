"use server";
import { actor, done, intOrNull, isDay, numOrNull, str } from "@/lib/act";
import { friendly } from "@/lib/format";
import { DOC_MAX_BYTES, DOC_TYPES } from "@/lib/people";
import { deleteObject, discardIssued, documentKey, headObject, issuedTo, keyBelongsTo, presignPut, sealKey, storageReady } from "@/lib/r2";
import type { ActionResult } from "@/components/action-form";

// The person themself, or payroll / the HR Head on their behalf.
async function who(employeeId: number) {
  const a = await actor();
  const payroll = a.roles.includes("payroll") || a.roles.includes("hr_head");
  if (!(payroll || a.employeeId === employeeId)) return null;
  return { ...a, payroll };
}

export async function prepareProof(employeeId: number, contentType: string, size: number): Promise<{ error: string } | { url: string; key: string }> {
  const a = await who(employeeId);
  if (!a) return { error: "You cannot add proofs for this person." };
  if (!storageReady()) return { error: "File storage is not set up yet." };
  if (!DOC_TYPES.includes(contentType)) return { error: "Upload a PDF, Word file or image (JPEG, PNG, WebP)." };
  if (!Number.isFinite(size) || size <= 0 || size > DOC_MAX_BYTES) return { error: "A file can be up to 10 MB." };
  const key = await sealKey(documentKey(a.org.id, employeeId, contentType), a.userId);
  return { key, url: await presignPut(key) };
}

type Item = { code: string; amount: number; description: string; proof_key: string | null };

export async function saveDeclaration(input: { employeeId: number; fy: string; regime: string; metro: boolean; prevIncome: string; prevTds: string; items: Item[] }): Promise<ActionResult> {
  const a = await who(input.employeeId);
  if (!a) return { error: "You cannot change this declaration." };
  if (!isDay(input.fy) || !input.fy.endsWith("-04-01")) return { error: "Choose the financial year." };
  if (input.regime !== "new" && input.regime !== "old") return { error: "Choose a tax regime." };
  const items = (input.items ?? []).filter((i) => i.code && Number(i.amount) > 0).slice(0, 60);
  // a proof key already stored for this person stays; a new one must have been issued to the signed-in person just now
  const { data: old } = await a.ldb.from("tax_decl_item").select("proof_key").eq("org_id", a.org.id).eq("employee_id", input.employeeId);
  const stored = new Set<string>(((old ?? []) as { proof_key: string | null }[]).map((r) => r.proof_key).filter((k): k is string => !!k));
  const fresh = items.map((i) => i.proof_key).filter((k): k is string => !!k && !stored.has(k));
  for (const k of fresh) {
    if (!keyBelongsTo(k, a.org.id, input.employeeId) || !(await issuedTo(k, a.userId))) return { error: "A proof file does not belong here. Attach it again." };
    const head = await headObject(k);
    if (!head || head.size <= 0 || head.size > DOC_MAX_BYTES) {
      for (const f of fresh) await discardIssued(f, a.userId);
      return { error: "A proof file did not arrive. Attach it again." };
    }
  }
  const data: Record<string, unknown> = {
    regime: input.regime, metro: !!input.metro,
    items: items.map((i) => ({ code: i.code, amount: Number(i.amount), description: (i.description ?? "").slice(0, 200), proof_key: i.proof_key || null })),
  };
  if (a.payroll) { data.prev_income = numOrNull(input.prevIncome) ?? 0; data.prev_tds = numOrNull(input.prevTds) ?? 0; }
  const { error } = await a.ldb.rpc("save_tax_declaration", { p_org: a.org.id, p_employee: input.employeeId, p_fy: input.fy, p_data: data });
  if (error) {
    for (const f of fresh) await discardIssued(f, a.userId);
    return { error: friendly(error.message) };
  }
  // proofs the person removed are deleted from storage
  const keep = new Set(items.map((i) => i.proof_key).filter(Boolean));
  for (const k of stored) if (!keep.has(k)) { const { data: still } = await a.ldb.from("tax_decl_item").select("id").eq("org_id", a.org.id).eq("proof_key", k).limit(1); if (!still?.length) await deleteObject(k); }
  return done("Declaration saved.");
}

export async function verifyItem(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const status = str(f, "status");
  const { error } = await ldb.rpc("verify_tax_item", { p_item: intOrNull(str(f, "item")), p_amount: numOrNull(str(f, "amount")), p_status: status, p_note: str(f, "note") || null });
  return error ? { error: friendly(error.message) } : done(status === "verified" ? "Verified." : status === "rejected" ? "Rejected." : "Reopened.");
}
export async function setStage(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org } = await actor();
  const fy = str(f, "fy");
  if (!isDay(fy)) return { error: "Choose the year." };
  const { data, error } = await ldb.rpc("set_declaration_stage", { p_org: org.id, p_fy: fy, p_stage: str(f, "stage") });
  return error ? { error: friendly(error.message) } : done(`${data ?? 0} declaration(s) updated.`);
}
