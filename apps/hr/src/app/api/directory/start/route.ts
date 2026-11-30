import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { getCtx } from "@/lib/context";
import { authorizeUrl } from "@/lib/directory";
import { providerConfig, redirectBase, redirectUri, type Provider } from "@/lib/directory-config";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

// Starts the read-only directory connection. Owner or HR Head only (the database checks again when the token is saved).
// A random state in a short-lived cookie shared across the base domain guards the return; the return address is one fixed host.
export async function GET(request: NextRequest) {
  const back = (m: string) => NextResponse.redirect(new URL(`/settings/directory?msg=${m}`, request.url));
  const provider = request.nextUrl.searchParams.get("provider");
  if (provider !== "google" && provider !== "microsoft") return back("bad");
  const cfg = providerConfig(provider as Provider);
  if (!cfg || !redirectBase().startsWith("https://")) return back("off");
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isHrHead) return back("denied");
  const host = (request.headers.get("host") ?? "").split(":")[0].toLowerCase();
  if (!host.endsWith("." + BASE) && host !== BASE) return back("off");
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(authorizeUrl(provider as Provider, cfg.id, redirectUri(), state));
  res.cookies.set("hr_dir_oauth", JSON.stringify({ state, provider, org: ctx.org.id, origin: `https://${host}` }), {
    httpOnly: true, secure: true, sameSite: "lax", path: "/api/directory", maxAge: 600, domain: "." + BASE,
  });
  return res;
}
