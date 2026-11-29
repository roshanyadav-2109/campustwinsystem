import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { safeNext } from "@/lib/safe-next";
import { appRootWithToken, exchangeCode, meWithToken, readOdPersonalState } from "@/lib/onedrive";
import { grantedAppFolder, trusted } from "../../shared";

// Step 2: Microsoft sends the student or parent back with a one-time code. Swap it for tokens, open the app's own
// folder in their OneDrive ("Apps/CampusTwin"), keep the refresh token in the vault, and return them to the
// homework page they came from.
export async function GET(request: NextRequest) {
  const domain = cookieDomainForHost(request.headers.get("host"));
  const saved = await readOdPersonalState(request.cookies.get("ms_pdrive")?.value);
  const origin = trusted(saved?.origin, request.nextUrl.origin);
  const next = safeNext(saved?.next || "/dashboard/homework");
  const done = (q: string) => {
    const res = NextResponse.redirect(new URL(`${next}${next.includes("?") ? "&" : "?"}${q}`, origin));
    res.cookies.delete({ name: "ms_pdrive", path: "/api/onedrive/personal", ...(domain ? { domain } : {}) });
    return res;
  };
  const fail = (reason: string, detail?: string) => { if (detail) console.error("[onedrive-pcb]", reason, detail); return done(`onedrive=error&reason=${reason}`); };

  const p = request.nextUrl.searchParams;
  if (p.get("error")) return fail(p.get("error") === "access_denied" ? "cancelled" : "microsoft_error", p.get("error_description") ?? undefined);
  const code = p.get("code");
  if (!saved || !code || p.get("state") !== saved.state) return fail("expired", "state mismatch");

  const admin = createAdminClient();
  const { data: who } = await admin.auth.admin.getUserById(saved.userId);
  if (!who?.user) return fail("not_allowed", "user gone");

  const t = await exchangeCode(code, new URL("/api/onedrive/personal/callback", request.nextUrl.origin).toString());
  if ("error" in t) return fail(t.error === "no_offline" ? "no_offline" : "microsoft_error", t.error);
  if (!grantedAppFolder(t.scope)) return fail("no_drive_permission");
  const me = await meWithToken(t.access);
  if (!me) return fail("microsoft_error", "no email");

  let root: string;
  try { root = await appRootWithToken(t.access); }
  catch (e) { return fail("folder_failed", String(e)); }

  const { error } = await admin.rpc("pmsdrive_save_connection" as never, { p_user: saved.userId, p_email: me.email, p_refresh: t.refresh, p_root: root } as never);
  if (error) return fail("save_failed", error.message);
  return done("onedrive=connected");
}
