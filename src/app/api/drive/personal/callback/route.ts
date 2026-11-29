import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { safeNext } from "@/lib/safe-next";
import { createFolderWithToken, findFolderWithToken, readPersonalState, revokeToken } from "@/lib/gdrive";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
const ROOT = "CampusTwin";

// Only our own hosts are trusted to be sent back to.
function trusted(origin: string | undefined, fallback: string): string {
  try {
    const u = new URL(origin ?? "");
    const h = u.hostname.toLowerCase();
    if (h === BASE || h.endsWith("." + BASE) || u.origin === fallback) return u.origin;
  } catch { /* ignore */ }
  return fallback;
}

function claimsOf(idToken: string | undefined): { email?: string; email_verified?: boolean; aud?: string } | null {
  try { return JSON.parse(Buffer.from((idToken ?? "").split(".")[1] ?? "", "base64url").toString()); } catch { return null; }
}

// Step 2: Google sends the student or parent back with a one-time code. Swap it for tokens, find or make the
// "CampusTwin" folder in their Drive, keep the refresh token in the database vault, and return them to the
// homework page they came from.
export async function GET(request: NextRequest) {
  const domain = cookieDomainForHost(request.headers.get("host"));
  const saved = await readPersonalState(request.cookies.get("g_pdrive")?.value);
  const origin = trusted(saved?.origin, request.nextUrl.origin);
  const next = safeNext(saved?.next || "/dashboard/homework");
  const done = (q: string) => {
    const res = NextResponse.redirect(new URL(`${next}${next.includes("?") ? "&" : "?"}${q}`, origin));
    res.cookies.delete({ name: "g_pdrive", path: "/api/drive/personal", ...(domain ? { domain } : {}) });
    return res;
  };
  const fail = (reason: string, detail?: string) => { if (detail) console.error("[pdrive-cb]", reason, detail); return done(`pdrive=error&reason=${reason}`); };

  const p = request.nextUrl.searchParams;
  if (p.get("error")) return fail(p.get("error") === "access_denied" ? "cancelled" : "google_error");
  const code = p.get("code");
  if (!saved || !code || p.get("state") !== saved.state) return fail("expired", "state mismatch");

  const admin = createAdminClient();
  const { data: who } = await admin.auth.admin.getUserById(saved.userId);
  if (!who?.user) return fail("not_allowed", "user gone");

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID ?? "", client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      redirect_uri: new URL("/api/drive/personal/callback", request.nextUrl.origin).toString(), grant_type: "authorization_code" }),
  });
  const t = (await tokenRes.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; id_token?: string; scope?: string; error?: string };
  if (!tokenRes.ok || !t.access_token) return fail("google_error", `token ${tokenRes.status} ${t.error ?? ""}`);
  if (!t.refresh_token) { await revokeToken(t.access_token); return fail("no_offline"); }
  if (!(t.scope ?? "").split(" ").includes("https://www.googleapis.com/auth/drive.file")) { await revokeToken(t.refresh_token); return fail("no_drive_permission"); }
  const claims = claimsOf(t.id_token);
  const email = claims?.email?.trim().toLowerCase();
  if (!email || !claims?.email_verified || claims.aud !== process.env.GOOGLE_CLIENT_ID) { await revokeToken(t.refresh_token); return fail("google_error", "claims"); }

  // the same Google account connected again finds its old CampusTwin folder (the app made it, so it can see it)
  let root: string;
  try { root = (await findFolderWithToken(t.access_token, ROOT)) ?? (await createFolderWithToken(t.access_token, ROOT)); }
  catch (e) { await revokeToken(t.refresh_token); return fail("folder_failed", String(e)); }

  const { data: old } = await admin.rpc("pdrive_get_token" as never, { p_user: saved.userId } as never);
  const prev = ((old ?? []) as unknown as { refresh_token: string; google_email: string | null }[])[0];
  // only a DIFFERENT account's old token is revoked: revoking one token of the same Google account ends the whole
  // grant, which would cut off the new token too
  const oldToken = prev && prev.google_email?.toLowerCase() !== email ? prev.refresh_token : null;
  const { error } = await admin.rpc("pdrive_save_connection" as never, { p_user: saved.userId, p_email: email, p_refresh: t.refresh_token, p_root: root } as never);
  if (error) { await revokeToken(t.refresh_token); return fail("save_failed", error.message); }
  if (oldToken && oldToken !== t.refresh_token) await revokeToken(oldToken);
  return done("pdrive=connected");
}
