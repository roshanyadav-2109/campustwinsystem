"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Certificates (0946): a student, or a parent of a school student, asks here; the office prepares and issues it in Eternity
// Desk; the issued certificate comes back here. The database takes the person from the session and checks everything.
export type CertResult = { ok?: string; error?: string } | null;
type Fail = { ok: false; error: string };

const short = (m: string | undefined, fallback: string) => (m && m.length < 200 ? m : fallback);

export async function requestCertificate(_: CertResult, f: FormData): Promise<CertResult> {
  const student = Number(f.get("student_id"));
  const kind = String(f.get("kind") ?? "");
  const copies = Number(f.get("copies") ?? 1);
  if (!Number.isInteger(student) || student <= 0) return { error: "Choose whose certificate this is." };
  if (!kind) return { error: "Choose the certificate." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cert_request_new" as never, {
    p_student: student, p_kind: kind, p_copies: Number.isInteger(copies) ? copies : 1,
    p_purpose: String(f.get("purpose") ?? "").slice(0, 300), p_idem: String(f.get("idem") ?? ""),
  } as never);
  if (error) return { error: short(error.message, "That did not work. Please try again.") };
  revalidatePath("/dashboard/certificates");
  return { ok: "Sent to the office. You will see it here when it is ready." };
}

export async function withdrawCertificateRequest(id: number): Promise<{ ok: true } | Fail> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("cert_request_withdraw" as never, { p_id: id } as never);
  if (error) return { ok: false, error: short(error.message, "That did not work. Please try again.") };
  revalidatePath("/dashboard/certificates");
  return { ok: true };
}

// A two-minute download link for one of the person's own issued certificates.
export async function certificateDownload(id: number): Promise<{ ok: true; url: string } | Fail> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_certificate_file" as never, { p_id: id } as never);
  const f = data as unknown as { key: string; store: "desk" | "campustwin"; name: string } | null;
  if (error || !f?.key) return { ok: false, error: "This certificate has no file to download. Ask the office for a copy." };
  const r2 = await import("@/lib/r2");
  const ext = (/\.([a-z0-9]{1,8})$/i.exec(f.key)?.[1] ?? "pdf").toLowerCase();
  const name = `${f.name}.${ext}`;
  try {
    const url = f.store === "desk" ? await r2.presignDeskGetNamed(f.key, name) : await r2.presignGetNamed(f.key, name, true, 120);
    return { ok: true, url };
  } catch {
    return { ok: false, error: "The file could not be opened. Please try again." };
  }
}
