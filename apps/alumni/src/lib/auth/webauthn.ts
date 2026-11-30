import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";

// Passkeys (WebAuthn). The relying party id is the base domain, so one passkey works on every *.campustwin.org site.
// Credentials live in core.passkey (migration 0290), shared by every Eternity product.
const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
export const RP_NAME = "Eternity";

export async function rp(): Promise<{ id: string; origin: string }> {
  const raw = (await headers()).get("host") ?? "";
  const host = raw.split(":")[0].toLowerCase();
  if (host === BASE || host.endsWith("." + BASE)) return { id: BASE, origin: `https://${host}` };
  if (host === "localhost" || host === "127.0.0.1") return { id: host, origin: `http://${raw}` }; // local testing only
  throw new Error("Passkeys are not available on this address");
}

const mac = (s: string) => createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").update(s).digest("base64url");
const COOKIE = "wa_chal";

// The one-time challenge travels in a signed, httpOnly cookie bound to the person and the purpose, valid 5 minutes,
// and is taken (deleted) the first time it is read.
export async function saveChallenge(purpose: "reg" | "auth", userId: string, challenge: string) {
  const exp = Date.now() + 5 * 60_000;
  const body = `${purpose}.${userId}.${exp}.${challenge}`;
  (await cookies()).set(COOKIE, `${body}.${mac(body)}`, { httpOnly: true, secure: true, sameSite: "strict", path: "/", maxAge: 300 });
}
export async function takeChallenge(purpose: "reg" | "auth", userId: string): Promise<string | null> {
  const jar = await cookies();
  const v = jar.get(COOKIE)?.value;
  jar.delete(COOKIE);
  if (!v) return null;
  const i = v.lastIndexOf(".");
  const body = v.slice(0, i), sig = v.slice(i + 1);
  const want = mac(body);
  if (sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  const [p, uid, exp, ...rest] = body.split(".");
  if (p !== purpose || uid !== userId || Number(exp) < Date.now()) return null;
  return rest.join(".");
}
