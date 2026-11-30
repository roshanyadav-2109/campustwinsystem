"use server";
import { headers } from "next/headers";
import { serviceClient } from "@/lib/service";

// The candidate's answer to an offer. The link (the token in the address) is the only credential;
// the database checks it, the typed name, and that it has not been used or expired.
export async function answerOffer(sub: string, token: string, decision: string, name: string): Promise<{ ok: boolean; error?: string; decision?: string }> {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(sub) || !/^[0-9a-f]{48}$/.test(token) || !["accepted", "declined"].includes(decision)) {
    return { ok: false, error: "This link is no longer valid." };
  }
  const h = await headers();
  const ip = h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const { data, error } = await serviceClient("hr").rpc("public_offer_decide", {
    p_sub: sub, p_token: token, p_decision: decision, p_name: String(name ?? "").slice(0, 200), p_ip: ip,
  });
  if (error || !data) return { ok: false, error: "Your answer could not be saved. Please try again." };
  const r = data as { ok: boolean; error?: string; decision?: string };
  return r.ok ? { ok: true, decision: r.decision } : { ok: false, error: r.error ?? "Your answer could not be saved." };
}
