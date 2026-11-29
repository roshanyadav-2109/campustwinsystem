import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { appRootWithToken, exchangeCode, folderWithToken, meWithToken, readOdState } from "@/lib/onedrive";
import { grantedAppFolder, trusted } from "../../shared";

// Step 2: Microsoft sends the admin (or the person who opened an invite) back with a one-time code. Swap it for
// tokens, make the institution's folder inside the app's own OneDrive folder, and keep the refresh token in the vault.
export async function GET(request: NextRequest) {
  const domain = cookieDomainForHost(request.headers.get("host"));
  const saved = await readOdState(request.cookies.get("ms_drive")?.value);
  const origin = trusted(saved?.origin, request.nextUrl.origin);
  const invite = saved?.invite;
  const done = (q: string) => {
    const res = NextResponse.redirect(new URL(`${invite ? "/api/onedrive/invite/done" : "/dashboard/settings/files"}?${q}`, origin));
    res.cookies.delete({ name: "ms_drive", path: "/api/onedrive", ...(domain ? { domain } : {}) });
    return res;
  };
  const fail = (reason: string, detail?: string) => { if (detail) console.error("[onedrive-cb]", reason, detail); return done(`onedrive=error&reason=${reason}`); };

  const p = request.nextUrl.searchParams;
  if (p.get("error")) return fail(p.get("error") === "access_denied" ? "cancelled" : "microsoft_error", p.get("error_description") ?? undefined);
  const code = p.get("code");
  if (!saved || !code || p.get("state") !== saved.state) return fail("expired", "state mismatch");

  // the state is signed and was made only after the admin's session (or the invite) was checked; the staff record
  // it names must still be at that school
  const admin = createAdminClient();
  const { data: staffRow } = await admin.from("staff").select("id").eq("id", saved.staffId).eq("school_id", saved.schoolId).maybeSingle();
  if (!staffRow) return fail("not_allowed", "staff gone");
  if (invite) {
    const { data: open } = await admin.rpc("drive_invite_still_open" as never, { p_id: invite, p_school: saved.schoolId } as never);
    if (!open) return fail("expired", "invite closed");
  }

  const t = await exchangeCode(code, new URL("/api/onedrive/connect/callback", request.nextUrl.origin).toString());
  if ("error" in t) return fail(t.error === "no_offline" ? "no_offline" : "microsoft_error", t.error);
  if (!grantedAppFolder(t.scope)) return fail("no_drive_permission");
  const me = await meWithToken(t.access);
  if (!me) return fail("microsoft_error", "no email");

  const { data: school } = await admin.from("school").select("name").eq("id", saved.schoolId).maybeSingle();
  let root: string;
  try { root = await folderWithToken(t.access, await appRootWithToken(t.access), `CampusTwin – ${(school as { name?: string } | null)?.name ?? "Institution"}`); }
  catch (e) { return fail("folder_failed", String(e)); }

  const { error } = await admin.rpc("msdrive_save_connection" as never, { p_school: saved.schoolId, p_email: me.email, p_refresh: t.refresh, p_root: root, p_by: saved.userId } as never);
  if (error) return fail("save_failed", error.message);
  if (invite) await admin.rpc("drive_invite_used" as never, { p_id: invite, p_school: saved.schoolId } as never);
  return done("onedrive=connected");
}
