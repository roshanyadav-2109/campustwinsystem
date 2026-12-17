"use server";
import { after } from "next/server";
import { CODE_RE, portalRpc } from "@/lib/portal";
import { partnerToken, setPartnerToken } from "@/lib/partner";
import { drainOutbox } from "@/lib/sender-run";
import { friendly } from "@/lib/format";

export type PResult = { error?: string; ok?: string; step?: "code"; email?: string; demoCode?: string; noSender?: boolean; go?: string } | null;
const s = (f: FormData, k: string, max = 200) => String(f.get(k) ?? "").trim().slice(0, max);
const known = (m: string) => /not open|valid|Too many|expired|session|agreed|taking/i.test(m);

export async function partnerCode(_: PResult, f: FormData): Promise<PResult> {
  const code = s(f, "code", 20), email = s(f, "email", 160).toLowerCase();
  if (!CODE_RE.test(code)) return { error: "This portal is not open." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter your email address." };
  const { data, error } = await portalRpc<{ sent: boolean; demo_code?: string; reason?: string }>("partner_code_request", { p_code: code, p_email: email });
  if (error) return { error: known(error) ? error : "Could not make a code. Try again in a minute." };
  if (data?.demo_code) return { step: "code", email, demoCode: data.demo_code };
  if (data?.sent) after(() => drainOutbox(1).then(() => undefined));
  return { step: "code", email, noSender: data?.reason === "no_sender" };
}

export async function partnerSignIn(_: PResult, f: FormData): Promise<PResult> {
  const code = s(f, "code", 20), email = s(f, "email", 160).toLowerCase(), otp = s(f, "otp", 10).replace(/\D/g, "");
  if (!CODE_RE.test(code)) return { error: "This portal is not open." };
  if (!/^\d{6}$/.test(otp)) return { step: "code", email, error: "Enter the 6-digit code." };
  const { data, error } = await portalRpc<string>("partner_sign_in", { p_code: code, p_email: email, p_otp: otp });
  if (error) return { step: "code", email, error: known(error) ? error : "Could not sign you in. Try again." };
  if (!data) return { step: "code", email, error: "That code is not right." };
  await setPartnerToken(code, data);
  return { go: `/partner/${code}` };
}

export async function partnerSignOut(f: FormData): Promise<void> {
  const code = s(f, "code", 20);
  if (!CODE_RE.test(code)) return;
  await portalRpc("partner_sign_out", { p_code: code, p_token: (await partnerToken()) ?? "" });
  await setPartnerToken(code, null);
}

export async function addStudent(_: PResult, f: FormData): Promise<PResult> {
  const code = s(f, "code", 20);
  const token = await partnerToken();
  if (!CODE_RE.test(code) || !token) return { error: "Your session has ended. Sign in again." };
  const p = { full_name: s(f, "full_name", 120), phone: s(f, "phone", 20), email: s(f, "email", 160), city: s(f, "city", 80), programme_id: s(f, "programme_id", 18) || null,
    note: s(f, "note", 300), consent: f.get("consent") === "on" };
  if (p.full_name.length < 2) return { error: "Enter the student's name." };
  if (!p.phone && !p.email) return { error: "Enter a mobile number or an email." };
  const { data, error } = await portalRpc<{ added: boolean; lead_no?: string; message?: string }>("partner_add_lead", { p_code: code, p_token: token, p });
  if (error) return { error: known(error) ? friendly(error) : "Could not add the student. Check the details." };
  if (!data?.added) return { error: data?.message ?? "Not added." };
  return { ok: `Added (${data.lead_no}). The admissions office will contact the student.` };
}
