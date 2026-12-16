"use server";
import { serviceClient } from "@/lib/service";

// The public enquiry form's one action. Runs with the service key (visitors have no login) through adm.public_enquiry (1041), which
// checks the institution's public code, its plan and the consent tick, catches repeats and assigns a counsellor. The edge form limit
// (src/core/edge-limits.ts, RL_FORMS) counts every post from a signed-out browser; a hidden field catches simple bots.
export type EnquiryResult = { error?: string; done?: { lead_no: string; name: string } } | null;
const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid", "referrer"];
const s = (f: FormData, k: string, max: number) => String(f.get(k) ?? "").trim().slice(0, max);

export async function sendEnquiry(_: EnquiryResult, f: FormData): Promise<EnquiryResult> {
  const code = s(f, "code", 20).toLowerCase();
  if (!/^[a-z0-9]{6,20}$/.test(code)) return { error: "This form is not open." };
  if (s(f, "website", 200)) return { done: { lead_no: "", name: "" } };   // a bot filled the hidden field: pretend it worked
  if (f.get("consent") !== "on") return { error: "Please tick the box to agree to be contacted." };
  const full_name = s(f, "full_name", 120), phone = s(f, "phone", 20), email = s(f, "email", 160);
  if (full_name.length < 2) return { error: "Enter the student's name." };
  if (!phone && !email) return { error: "Enter a mobile number or an email." };
  const utm: Record<string, string> = {};
  for (const k of UTM) { const v = s(f, k, 120); if (v) utm[k] = v; }
  const p = {
    full_name, phone, email, city: s(f, "city", 80), state: s(f, "state", 60), programme_id: s(f, "programme_id", 18) || null,
    last_exam: s(f, "last_exam", 80), last_exam_pct: s(f, "last_exam_pct", 6), note: s(f, "note", 500), consent: true,
    source_key: s(f, "src", 64) || null, utm,
  };
  const { data, error } = await serviceClient("adm").rpc("public_enquiry", { p_code: code, p });
  if (error) {
    const m = error.message;
    return { error: /not open|consent|valid|Enter/.test(m) ? m : "The enquiry could not be sent. Please try again in a minute." };
  }
  const d = data as { lead_no: string; name: string };
  return { done: { lead_no: d.lead_no, name: d.name } };
}
