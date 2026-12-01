"use server";
import { serviceClient } from "@/lib/service";
import { clientIp, failed, lockedFor } from "@/lib/throttle";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Outside candidates register for a pool or off-campus drive whose public page the office has set to "open". The address is kept
// only as a salted hash (the database caps 10 registrations per address an hour); the shared throttle slows down repeated tries.
async function hashIp(ip: string): Promise<string> {
  const salt = process.env.PLC_R2_SECRET_ACCESS_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`plc-apply|${salt}|${ip}`));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

export async function registerOutside(_: ActionResult, f: FormData): Promise<ActionResult> {
  const code = String(f.get("code") ?? "");
  if (!/^[a-z0-9]{6,16}$/.test(code)) return { error: "This page is not available." };
  if (String(f.get("website") ?? "")) return { ok: "Registered." };   // a field people never see: bots fill it
  const ip = await clientIp();
  const key = `plc-apply:${ip}`;
  if ((await lockedFor(key)) > 0) return { error: "Too many tries from this connection. Please wait a few minutes." };
  const s = (k: string, n: number) => String(f.get(k) ?? "").trim().slice(0, n);
  const email = s("email", 254).toLowerCase();
  if (!s("full_name", 150) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !s("college", 200)) return { error: "Give your name, email and college." };
  if (f.get("consent") !== "on") return { error: "Tick the box to agree to share these details with the recruiter." };
  const { error } = await serviceClient("plc").rpc("public_register", {
    p_code: code, p_ip_hash: await hashIp(ip),
    p: { full_name: s("full_name", 150), email, phone: s("phone", 20), college: s("college", 200), programme: s("programme", 120), batch_year: s("batch_year", 4), cgpa: s("cgpa", 5) },
  });
  if (error) {
    await failed(key, 10);
    return { error: /violates check|invalid input/.test(error.message) ? "Some details are not valid. Please check and try again." : friendly(error.message) };
  }
  return { ok: "Registered. The placement office will contact you by email." };
}
