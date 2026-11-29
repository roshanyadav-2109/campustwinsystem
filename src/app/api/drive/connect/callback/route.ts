import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { createFolderWithToken, findFolderWithToken, readState, revokeToken } from "@/lib/gdrive";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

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

// Step 2: Google sends the admin back with a one-time code. Swap it for tokens, make the institution's root
// folder in their Drive, and keep the refresh token in the database vault.
export async function GET(request: NextRequest) {
  const domain = cookieDomainForHost(request.headers.get("host"));
  const saved = await readState(request.cookies.get("g_drive")?.value);
  const origin = trusted(saved?.origin, request.nextUrl.origin);
  // a Drive invite (0236): the person is not signed in to CampusTwin, so they land on a plain page instead
  const invite = (saved as { invite?: number } | null)?.invite;
  const done = (q: string) => {
    const res = NextResponse.redirect(new URL(`${invite ? "/api/drive/invite/done" : "/dashboard/settings/files"}?${q}`, origin));
    res.cookies.delete({ name: "g_drive", path: "/api/drive", ...(domain ? { domain } : {}) });
    return res;
  };
  const fail = (reason: string, detail?: string) => { if (detail) console.error("[drive-cb]", reason, detail); return done(`drive=error&reason=${reason}`); };

  const p = request.nextUrl.searchParams;
  if (p.get("error")) return fail(p.get("error") === "access_denied" ? "cancelled" : "google_error");
  const code = p.get("code");
  if (!saved || !code || p.get("state") !== saved.state) return fail("expired", "state mismatch");

  // the state is signed and was made only after the start route checked the admin's session; still, the staff
  // record it names must still be at that school
  const admin = createAdminClient();
  const { data: staffRow } = await admin.from("staff").select("id").eq("id", saved.staffId).eq("school_id", saved.schoolId).maybeSingle();
  if (!staffRow) return fail("not_allowed", "staff gone");
  if (invite) {
    const { data: open } = await admin.rpc("drive_invite_still_open" as never, { p_id: invite, p_school: saved.schoolId } as never);
    if (!open) return fail("expired", "invite closed");
  }

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID ?? "", client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      redirect_uri: new URL("/api/drive/connect/callback", request.nextUrl.origin).toString(), grant_type: "authorization_code" }),
  });
  const t = (await tokenRes.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; id_token?: string; scope?: string; error?: string };
  if (!tokenRes.ok || !t.access_token) return fail("google_error", `token ${tokenRes.status} ${t.error ?? ""}`);
  if (!t.refresh_token) { await revokeToken(t.access_token); return fail("no_offline"); }
  if (!(t.scope ?? "").split(" ").includes("https://www.googleapis.com/auth/drive.file")) { await revokeToken(t.refresh_token); return fail("no_drive_permission"); }
  const claims = claimsOf(t.id_token);
  const email = claims?.email?.trim().toLowerCase();
  if (!email || !claims?.email_verified || claims.aud !== process.env.GOOGLE_CLIENT_ID) { await revokeToken(t.refresh_token); return fail("google_error", "claims"); }

  const { data: school } = await admin.from("school").select("name").eq("id", saved.schoolId).maybeSingle();
  let root: string;
  try { const rootName = `CampusTwin – ${(school as { name?: string } | null)?.name ?? "Institution"}`;
    root = (await findFolderWithToken(t.access_token, rootName)) ?? (await createFolderWithToken(t.access_token, rootName)); }
  catch (e) { await revokeToken(t.refresh_token); return fail("folder_failed", String(e)); }

  // a previous account's token is revoked once the new one is saved
  const { data: old } = await admin.rpc("drive_get_token" as never, { p_school: saved.schoolId } as never);
  const prev = ((old ?? []) as unknown as { refresh_token: string; google_email: string | null }[])[0];
  // only a DIFFERENT account's old token is revoked: revoking one token of the same Google account ends the whole
  // grant, which would cut off the new token too
  const oldToken = prev && prev.google_email?.toLowerCase() !== email.toLowerCase() ? prev.refresh_token : null;
  const { error } = await admin.rpc("drive_save_connection" as never, { p_school: saved.schoolId, p_email: email, p_refresh: t.refresh_token, p_root: root, p_by: saved.userId } as never);
  if (error) { await revokeToken(t.refresh_token); return fail("save_failed", error.message); }
  if (oldToken && oldToken !== t.refresh_token) await revokeToken(oldToken);
  if (invite) await admin.rpc("drive_invite_used" as never, { p_id: invite, p_school: saved.schoolId } as never);
  return done("drive=connected");
}
