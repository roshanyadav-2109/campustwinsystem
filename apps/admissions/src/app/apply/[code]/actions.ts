"use server";
import { after } from "next/server";
import { CODE_RE, portalRpc, portalToken, setPortalToken } from "@/lib/portal";
import { drainOutbox } from "@/lib/sender-run";

// The applicant portal's actions (1042). No Eternity login: the one-time code and the session token. Posts from signed-out browsers
// count against the edge form limit (src/core/edge-limits.ts).
export type CodeResult = { error?: string; step?: "code"; email?: string; demoCode?: string; noSender?: boolean; go?: string } | null;
const s = (f: FormData, k: string, max = 200) => String(f.get(k) ?? "").trim().slice(0, max);
const known = (m: string) => /not open|valid|Too many|expired|session|closed|Please|cannot|Unknown form|mobile/i.test(m);

export async function requestCode(_: CodeResult, f: FormData): Promise<CodeResult> {
  const code = s(f, "code", 20), email = s(f, "email", 160).toLowerCase();
  if (!CODE_RE.test(code)) return { error: "This portal is not open." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter your email address." };
  const { data, error } = await portalRpc<{ sent: boolean; demo_code?: string; reason?: string }>("portal_code_request", { p_code: code, p_email: email });
  if (error) return { error: known(error) ? error : "Could not make a code. Try again in a minute." };
  if (data?.demo_code) return { step: "code", email, demoCode: data.demo_code };
  if (data?.sent) after(() => drainOutbox(1).then(() => undefined));   // the code email goes now, not at the next schedule
  return { step: "code", email, noSender: data?.reason === "no_sender" };
}

export async function signIn(_: CodeResult, f: FormData): Promise<CodeResult> {
  const code = s(f, "code", 20), email = s(f, "email", 160).toLowerCase(), otp = s(f, "otp", 10).replace(/\D/g, "");
  if (!CODE_RE.test(code)) return { error: "This portal is not open." };
  if (!/^\d{6}$/.test(otp)) return { step: "code", email, error: "Enter the 6-digit code." };
  const { data, error } = await portalRpc<string>("portal_sign_in", { p_code: code, p_email: email, p_otp: otp });
  if (error) return { step: "code", email, error: known(error) ? error : "Could not sign you in. Try again." };
  if (!data) return { step: "code", email, error: "That code is not right. Check it and try again." };
  await setPortalToken(code, data);
  return { go: `/apply/${code}` };
}

export async function signOut(f: FormData): Promise<void> {
  const code = s(f, "code", 20);
  if (!CODE_RE.test(code)) return;
  await portalRpc("portal_sign_out", { p_code: code, p_token: (await portalToken()) ?? "" });
  await setPortalToken(code, null);
}

export type SaveResult = { error?: string; ok?: string; go?: string } | null;
const YES = (f: FormData, k: string) => f.get(k) === "on" || f.get(k) === "yes";

export async function saveApplication(_: SaveResult, f: FormData): Promise<SaveResult> {
  const code = s(f, "code", 20), form = Number(s(f, "form", 18));
  const token = await portalToken();
  if (!CODE_RE.test(code) || !Number.isInteger(form) || form <= 0) return { error: "Unknown form." };
  if (!token) return { error: "Your session has ended. Sign in again.", go: `/apply/${code}` };
  const submit = s(f, "intent") === "submit";
  const answers: Record<string, string> = {};
  for (const [k, v] of f.entries()) if (k.startsWith("q_") && typeof v === "string" && v.trim()) answers[k.slice(2)] = v.trim().slice(0, 2000);
  const p = {
    full_name: s(f, "full_name", 120), dob: s(f, "dob", 10), gender: s(f, "gender", 10), phone: s(f, "phone", 20), category: s(f, "category", 10),
    pwd: YES(f, "pwd"), domicile_state: s(f, "domicile_state", 60), address: s(f, "address", 400), parent_name: s(f, "parent_name", 120),
    parent_phone: s(f, "parent_phone", 20), last_exam: s(f, "last_exam", 80), last_exam_board: s(f, "last_exam_board", 80), last_exam_pct: s(f, "last_exam_pct", 6),
    result_awaited: YES(f, "result_awaited"), entrance_exam: s(f, "entrance_exam", 60), entrance_score: s(f, "entrance_score", 30),
    programme1_id: s(f, "programme1_id", 18), programme2_id: s(f, "programme2_id", 18), programme3_id: s(f, "programme3_id", 18),
    wants_hostel: YES(f, "wants_hostel"), wants_transport: YES(f, "wants_transport"), answers, consent: YES(f, "consent"),
  };
  const { data, error } = await portalRpc<{ app_no?: string }>("portal_save", { p_code: code, p_token: token, p_form: form, p, p_submit: submit });
  if (error) return { error: known(error) ? error : "Could not save. Try again." };
  return submit ? { go: `/apply/${code}?sent=${encodeURIComponent(data?.app_no ?? "")}` } : { ok: "Saved. You can come back and finish it later." };
}

export async function withdraw(_: SaveResult, f: FormData): Promise<SaveResult> {
  const code = s(f, "code", 20), id = Number(s(f, "application", 18));
  const token = await portalToken();
  if (!CODE_RE.test(code) || !token || !Number.isInteger(id)) return { error: "Sign in again." };
  const { error } = await portalRpc("portal_withdraw", { p_code: code, p_token: token, p_application: id });
  return error ? { error: known(error) ? error : "Could not withdraw." } : { go: `/apply/${code}` };
}
