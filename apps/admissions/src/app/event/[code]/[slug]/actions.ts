"use server";
import { serviceClient } from "@/lib/service";

// Public event registration (1055) through adm.event_register: the institution's code and the event's own code decide the event.
export type RegResult = { error?: string; done?: { title: string; starts_at: string; online_link: string | null; venue: string | null } } | null;
const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"];
const s = (f: FormData, k: string, max: number) => String(f.get(k) ?? "").trim().slice(0, max);

export async function register(_: RegResult, f: FormData): Promise<RegResult> {
  const code = s(f, "code", 20).toLowerCase(), slug = s(f, "slug", 20).toLowerCase();
  if (!/^[a-z0-9]{6,20}$/.test(code) || !/^[a-f0-9]{10}$/.test(slug)) return { error: "Registration is closed." };
  if (s(f, "website", 200)) return { error: "Registration is closed." };
  if (f.get("consent") !== "on") return { error: "Please tick the box to agree to be contacted." };
  const full_name = s(f, "full_name", 120), phone = s(f, "phone", 20), email = s(f, "email", 160);
  if (full_name.length < 2) return { error: "Enter your name." };
  if (!phone && !email) return { error: "Enter a mobile number or an email." };
  const utm: Record<string, string> = {};
  for (const k of UTM) { const v = s(f, k, 120); if (v) utm[k] = v; }
  const { data, error } = await serviceClient("adm").rpc("event_register", { p_code: code, p_slug: slug, p: { full_name, phone, email, city: s(f, "city", 80), programme_id: s(f, "programme_id", 18) || null, consent: true, utm } });
  if (error) return { error: /closed|full|consent|valid|Enter/.test(error.message) ? error.message : "Could not register. Please try again in a minute." };
  return { done: data as { title: string; starts_at: string; online_link: string | null; venue: string | null } };
}
