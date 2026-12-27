"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { makeUpload, verifyFiles, type UploadAnswer } from "@/lib/attachments";
import { deleteObject } from "@/lib/r2";
import type { ActionResult } from "@/components/action-form";

// Certificates (0946): requests from students and parents in CampusTwin, issued here; the register of every certificate of
// the campuses this help desk serves. Every call runs in the agent's own session; the database checks the role, the campus
// (confirmed links, campus-limited roles) and the request.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => (/^\d{1,12}$/.test(str(f, k)) ? Number(str(f, k)) : null);
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
const CERT_TYPES = ["application/pdf", "image/jpeg", "image/png"];

async function worker() {
  const ctx = await getCtx();
  if (!ctx.canWork) throw new Error("You cannot change certificates here.");
  return { ctx, db: loose(ctx.db) };
}
const run = async (fn: () => Promise<ActionResult>): Promise<ActionResult> => {
  try { return await fn(); } catch (e) { return { error: friendly(e instanceof Error ? e.message : null) }; }
};
const done = (ok: string): ActionResult => { revalidatePath("/certificates"); return { ok }; };

// the prepared certificate goes straight to the help desk's private store
export async function presignCertificate(i: { name: string; size: number; type: string }): Promise<UploadAnswer> {
  const ctx = await getCtx();
  if (!ctx.canWork) return { error: "You cannot upload certificates here." };
  if (!CERT_TYPES.includes((i.type ?? "").toLowerCase())) return { error: "Upload the certificate as a PDF, JPG or PNG." };
  const up = await makeUpload({ org: ctx.org.id, subject: `staff:${ctx.userId}`, scope: "certificates", name: i.name, size: i.size, type: i.type, allowMedia: false });
  if ("key" in up) await loose(ctx.db).rpc("note_upload", { p_org: ctx.org.id, p_key: up.key });
  return up;
}

// one checked file from the form (or none)
async function oneFile(ctx: Awaited<ReturnType<typeof getCtx>>, raw: string): Promise<{ key: string | null; error?: string }> {
  let files: unknown = [];
  try { files = JSON.parse(raw || "[]"); } catch { files = []; }
  if (!Array.isArray(files) || files.length === 0) return { key: null };
  if (files.length > 1) return { key: null, error: "Attach one file: the certificate." };
  const v = await verifyFiles(files, { org: ctx.org.id, subject: `staff:${ctx.userId}`, allowMedia: false });
  if (v.error) return { key: null, error: v.error };
  const f = v.ok[0];
  if (!f || !CERT_TYPES.includes(f.mime)) { if (f) await deleteObject(f.key); return { key: null, error: "Upload the certificate as a PDF, JPG or PNG." }; }
  return { key: f.key };
}

export async function startRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await worker();
    const { error } = await db.rpc("cert_start", { p_org: ctx.org.id, p_id: num(f, "id") });
    return error ? { error: friendly(error.message) } : done("Marked as being prepared.");
  });
}

export async function billFee(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await worker();
    const amount = Number(str(f, "amount"));
    if (!Number.isFinite(amount) || amount <= 0) return { error: "Enter the fee in rupees." };
    const { error } = await db.rpc("cert_fee", { p_org: ctx.org.id, p_id: num(f, "id"), p_amount: amount });
    return error ? { error: friendly(error.message) } : done("Fee added. The family pays it with their fees.");
  });
}

export async function issueCertificate(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await worker();
    const number = str(f, "number");
    const on = str(f, "issued_on");
    if (number && !isDay(on)) return { error: "Enter the date of issue with your own number." };
    const file = await oneFile(ctx, str(f, "files"));
    if (file.error) return { error: file.error };
    const { error } = await db.rpc("cert_issue", { p_org: ctx.org.id, p_id: num(f, "id"), p_number: number || null, p_issued_on: number ? on : null,
      p_file_key: file.key, p_note: str(f, "note") || null });
    if (error) { if (file.key) await deleteObject(file.key); return { error: friendly(error.message) }; }
    return done("Issued. The student sees it in CampusTwin.");
  });
}

export async function rejectRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await worker();
    if (!str(f, "reason")) return { error: "Say why it cannot be issued." };
    const { error } = await db.rpc("cert_reject", { p_org: ctx.org.id, p_id: num(f, "id"), p_reason: str(f, "reason") });
    return error ? { error: friendly(error.message) } : done("Closed. The student sees the reason in CampusTwin.");
  });
}

export async function recordCertificate(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await worker();
    if (!isDay(str(f, "issued_on"))) return { error: "Enter the date it was issued." };
    const file = await oneFile(ctx, str(f, "files"));
    if (file.error) return { error: file.error };
    const { error } = await db.rpc("cert_record", { p_org: ctx.org.id, p_school: num(f, "campus"), p_admission_no: str(f, "admission_no"), p_kind: str(f, "kind"),
      p_number: str(f, "number") || null, p_issued_on: str(f, "issued_on"), p_file_key: file.key });
    if (error) { if (file.key) await deleteObject(file.key); return { error: friendly(error.message) }; }
    return done("Added.");
  });
}

// the old register from a file (1158): admission number, kind, certificate number, date (YYYY-MM-DD or DD-MM-YYYY), and
// every other column kept with the certificate. desk.cert_import records them as before.
export type RegisterRow = { line: number; raw: string[]; v: Record<string, string>; extras: { heading: string; value: string }[] };
export type RegisterResult = { error?: string; ok?: string; file?: number };
export async function importCertificates(campus: number, fileName: string, headings: string[], targets: string[], rows: RegisterRow[]): Promise<RegisterResult> {
  try {
    const { ctx, db } = await worker();
    if (!rows.length) return { error: "There are no certificates to add." };
    if (rows.length > 3000) return { error: "Add at most 3000 certificates at a time." };
    const sent = rows.map((r) => {
      const dm = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(r.v.issued_on ?? "");
      const issued_on = dm ? `${dm[3]}-${dm[2].padStart(2, "0")}-${dm[1].padStart(2, "0")}` : r.v.issued_on ?? "";
      return { ...r, v: { admission_no: r.v.admission_no ?? "", kind: (r.v.kind ?? "").toLowerCase().replace(/[^a-z]+/g, "_").replace(/^_|_$/g, ""), number: r.v.number ?? "", issued_on } };
    });
    const { data, error } = await db.rpc("cert_import_keep", { p_org: ctx.org.id, p_school: campus, p_file: fileName, p_headers: headings, p_matching: targets, p_rows: sent });
    if (error) return { error: friendly(error.message) };
    const r = data as { added: number; already: number; skipped: string[]; unknown: string[]; details: number; file: number };
    const extra = [
      r.already ? `${r.already} already recorded` : "",
      r.skipped.length ? `${r.skipped.length} skipped (${r.skipped.slice(0, 5).join("; ")})` : "",
      r.unknown.length ? `unknown admission numbers: ${r.unknown.slice(0, 10).join(", ")}` : "",
      r.details ? `${r.details} other detail${r.details === 1 ? "" : "s"} kept` : "",
    ].filter(Boolean).join(". ");
    revalidatePath("/certificates");
    return { ok: `${r.added} recorded.${extra ? ` ${extra}.` : ""}`, file: r.file };
  } catch (e) { return { error: friendly(e instanceof Error ? e.message : null) }; }
}

export async function withdrawCertificate(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run(async () => {
    const { ctx, db } = await worker();
    if (!str(f, "reason")) return { error: "Enter why the certificate is withdrawn." };
    const { error } = await db.rpc("cert_cancel", { p_org: ctx.org.id, p_cert: num(f, "id"), p_reason: str(f, "reason") });
    return error ? { error: friendly(error.message) } : done("Withdrawn. It now checks as cancelled.");
  });
}
