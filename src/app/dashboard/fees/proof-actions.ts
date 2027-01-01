"use server";
// Proof of an offline payment (1085): the student or parent uploads a picture or PDF against chosen dues; the accounts office
// checks it in Eternity Finance. The database takes the person from the session and checks the dues, amount and reference.
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type Fail = { ok: false; error: string };
const PROOF: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
const MAX = 10 * 1024 * 1024;
const short = (m: string | undefined) => (m && m.length < 200 ? m : "Something went wrong. Please try again.");
const isId = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) !== 0;

export async function signProofUpload(studentId: number, contentType: string, size: number): Promise<{ ok: true; key: string; uploadUrl: string } | Fail> {
  const ext = PROOF[contentType];
  if (!ext) return { ok: false, error: "Upload a PDF, JPG or PNG." };
  if (!(size > 0) || size > MAX) return { ok: false, error: "The file must be under 10 MB." };
  const supabase = await createClient();
  const { data: school } = await supabase.rpc("fee_proof_upload_ok" as never, { p_student: studentId } as never);
  if (!school) return { ok: false, error: "You can't upload proof here. Please contact the accounts office." };
  const { presignPrivatePut, tenantPrefixForSchool } = await import("@/lib/r2");
  const key = `${await tenantPrefixForSchool(Number(school))}/students/${studentId}/fee-proof/${crypto.randomUUID()}.${ext}`;
  return { ok: true, key, uploadUrl: await presignPrivatePut(key, 300, { maxBytes: MAX, type: contentType }) };
}

export async function sendProof(input: {
  studentId: number; bills: number[]; amount: number; paidOn: string; method: string; reference: string; bank: string; key: string; token: string;
}): Promise<{ ok: true; message: string } | Fail> {
  if (!isId(input.studentId) || !Array.isArray(input.bills) || !input.bills.length || !input.bills.every(isId)) return { ok: false, error: "Select what you paid for." };
  const { headPrivate } = await import("@/lib/r2");
  const file = await headPrivate(input.key);
  if (!file || file.size > MAX || !PROOF[file.contentType]) return { ok: false, error: "Upload failed. Please attach the file again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_fee_proof" as never, {
    p_student: input.studentId, p_bills: input.bills, p_amount: input.amount, p_paid_on: input.paidOn, p_method: input.method,
    p_reference: input.reference, p_bank: input.bank, p_file_key: input.key, p_token: input.token,
  } as never);
  if (error) return { ok: false, error: short(error.message) };
  revalidatePath("/dashboard/fees");
  return { ok: true, message: "Proof sent! The accounts office will check it." };
}

export async function withdrawProof(id: number): Promise<{ ok: true; message: string } | Fail> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_fee_proof" as never, { p_id: id } as never);
  if (error) return { ok: false, error: short(error.message) };
  revalidatePath("/dashboard/fees");
  return { ok: true, message: "Taken back." };
}

export async function proofFileLink(id: number): Promise<{ ok: true; url: string } | Fail> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_fee_proof_file" as never, { p_id: id } as never);
  if (!data) return { ok: false, error: "This file isn't available." };
  const { presignGet } = await import("@/lib/r2");
  return { ok: true, url: await presignGet(String(data)) };
}
