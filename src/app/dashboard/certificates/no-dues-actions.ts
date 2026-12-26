"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

// No dues at any time (1110): the student asks, the departments mark, and the certificate comes by itself when all are clear.
// The database takes the person from the session and checks everything.
type Res = { ok: true; message?: string } | { ok: false; error: string };
export type Snapshot = { name: string; admission_no: string | null; reg_no: string | null; programme: string | null; purpose: string; departments: string[] };
export type NoDuesCert = { id?: number; number: string; token: string; issued: string; cancelled: string | null; snapshot: Snapshot };

const call = async (fn: string, args: object, fallback: string): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> => {
  const { data, error } = await (await createClient()).rpc(fn as never, args as never);
  if (error) return { ok: false, error: error.code === "P0001" && error.message.length < 200 ? error.message : `${fallback} Try again.` };
  revalidatePath("/dashboard/certificates"); revalidatePath("/dashboard/graduation");
  return { ok: true, data };
};

export async function askNoDues(purpose: string, note: string): Promise<Res> {
  const r = await call("no_dues_ask", { p_purpose: purpose, p_note: note || null }, "The request was not sent.");
  return r.ok ? { ok: true, message: "Sent to the departments" } : r;
}
export async function withdrawNoDues(run: number): Promise<Res> {
  const r = await call("no_dues_withdraw", { p_run: run }, "It was not withdrawn.");
  return r.ok ? { ok: true, message: "Withdrawn" } : r;
}
export async function checkNoDues(run: number): Promise<Res> {
  const r = await call("no_dues_check", { p_run: run }, "The dues were not checked.");
  return r.ok ? { ok: true, message: r.data ? "All clear. The certificate is ready." : "Checked again" } : r;
}
export async function markNoDues(item: number, status: "clear" | "due" | "automatic", amount: string, note: string): Promise<Res> {
  const amt = amount.trim() ? Number(amount.replace(/,/g, "")) : null;
  if (amt !== null && (!Number.isFinite(amt) || amt < 0)) return { ok: false, error: "The amount must be a number." };
  const r = await call("no_dues_mark", { p_items: [item], p_status: status, p_amount: amt, p_note: note || null }, "It was not marked.");
  return r.ok ? { ok: true, message: status === "clear" ? "Marked clear" : status === "due" ? "Marked due. The student has been told." : "Your mark is undone" } : r;
}
export async function cancelNoDues(cert: number, reason: string): Promise<Res> {
  const r = await call("no_dues_cancel", { p_cert: cert, p_reason: reason }, "It was not cancelled.");
  return r.ok ? { ok: true, message: "Certificate cancelled" } : r;
}

export type NoDuesRow = { id: number; student_id: number; name: string; admission_no: string; photo: string | null; gender: string | null; purpose: string; note: string | null; asked: string;
  state: "open" | "done" | "cancelled"; cert: NoDuesCert | null;
  items: { id: number; dept_id: number; dept: string; status: "pending" | "clear" | "due"; home: string; can: boolean; manual: boolean; amount: number | null; note: string | null }[] };
export async function loadNoDues(): Promise<{ ok: true; rows: NoDuesRow[] } | { ok: false; error: string }> {
  const { data, error } = await (await createClient()).rpc("no_dues_requests" as never);
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : "The requests could not be loaded. Try again." };
  return { ok: true, rows: (data ?? []) as unknown as NoDuesRow[] };
}

/** What the print carries: the institution, its logo, who signs and where the code leads. */
export async function noDuesPrint(): Promise<{ school: string; logo: string | null; signer: { title: string; name: string | null }; verifyBase: string } | null> {
  const session = await getSession();
  if (!session) return null;
  const { data } = await (await createClient()).rpc("signatory" as never, { p_type: "registrar" } as never);
  const r = ((data ?? []) as unknown as { title: string; name: string }[])[0];
  return { school: session.school.name, logo: session.school.logoUrl, signer: { title: r?.title ?? "Registrar", name: r?.name ?? null },
    verifyBase: `https://verify${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/verify/` };
}
