"use server";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

// The public alumni / employer survey (0491). Visitors are not signed in, so this calls exactly one database
// function with the service-role key (obe_public_submit), which checks the token, the expiry, single use and the
// rate limits itself. The visitor's address is only used, hashed, for the rate limit (kept two days).
export type PublicResult = { ok: true } | { ok: false; error: string };

async function addressHash(token: string) {
  const h = await headers();
  const ip = h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`obe-survey:${token.slice(0, 16)}:${ip}`));
  return Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function submitPublicSurvey(token: string, ratings: Record<string, number>, name: string, organisation: string, website: string): Promise<PublicResult> {
  if (typeof token !== "string" || !/^[a-f0-9]{48,64}$/.test(token)) return { ok: false, error: "This link is not valid." };
  // honeypot: real visitors never fill it
  if (website) return { ok: true };
  if (!ratings || typeof ratings !== "object" || Object.keys(ratings).length === 0 || Object.keys(ratings).length > 60) return { ok: false, error: "Answer at least one question." };
  const clean: Record<string, number> = {};
  for (const [k, v] of Object.entries(ratings)) { if (!/^\d{1,18}$/.test(k) || !Number.isInteger(v)) return { ok: false, error: "Check your answers and try again" }; clean[k] = v; }
  const db = createAdminClient();
  const { error } = await db.rpc("obe_public_submit" as never, {
    p_token: token, p_ratings: clean, p_name: String(name ?? "").slice(0, 120), p_org: String(organisation ?? "").slice(0, 160), p_ip_hash: await addressHash(token),
  } as never);
  if (error) return { ok: false, error: error.code === "P0001" && error.message.length < 200 ? error.message : "We could not save your answers just now. Please try again in a little while." };
  return { ok: true };
}
