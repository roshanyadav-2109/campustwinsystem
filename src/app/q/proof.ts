import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import * as B from "@/lib/billing";
import { TOKEN_RE, proofCookie } from "@/lib/quote-link";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import type { SavedSignIn } from "@/app/auth/complete-sign-in";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

/** The end of "Continue with Google" from a quote page: Google's verified email against the quote's emails. Back to the
 *  quote on the address it started from (only ours), with the proof cookie shared across *.campustwin.org. */
export async function quoteProof(request: NextRequest, saved: SavedSignIn, token: string, email: string, cookie: { name: string; path: string; domain?: string }) {
  let origin = `https://console.${BASE}`;
  try { const o = new URL(saved.origin ?? ""); if (o.hostname === BASE || o.hostname.endsWith("." + BASE)) origin = o.origin; } catch { /* keep the console */ }
  if (!TOKEN_RE.test(token)) return NextResponse.redirect(new URL("/", origin));
  const r = await B.qProve(token, email, "google", request.headers.get("cf-connecting-ip"), request.headers.get("user-agent"));
  const res = NextResponse.redirect(new URL(`/q/${token}${r.secret ? "" : `?e=${encodeURIComponent(r.error ?? "Could not confirm your email.")}`}`, origin));
  res.cookies.delete(cookie);
  if (r.secret) {
    const domain = cookieDomainForHost(request.headers.get("host"));
    res.cookies.set({ ...proofCookie(token, r.secret), ...(domain ? { domain } : {}) });
  }
  return res;
}
