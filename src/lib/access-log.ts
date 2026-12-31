import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { slugFromHost } from "@/lib/host-slug";
import { currentDeviceName } from "@/lib/auth/device";

// The access log (migration 0250), written from the server. Never throws and
// never blocks what the person is doing: a failed log write is only reported.

type Attempt = { ok: boolean; email?: string | null; userId?: string | null; reason?: string | null; provider?: "google" | "microsoft" | "password" | "fingerprint" | "pin" | "zoho"; origin?: string | null; kind?: "sign_out" };

/** A sign-in that worked or failed (or a sign-out), with the browser's IP, country and user agent. */
export async function logSignInAttempt(request: { headers: { get(name: string): string | null } }, a: Attempt): Promise<void> {
  try {
    let slug: string | null = null;
    try { slug = slugFromHost(a.origin ? new URL(a.origin).hostname : request.headers.get("host")); } catch { slug = null; }
    if (!slug) { try { const ref = request.headers.get("referer"); slug = ref ? slugFromHost(new URL(ref).hostname) : null; } catch { slug = null; } }
    const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    await createAdminClient().rpc("access_log_sign_in" as never, {
      p_slug: slug && slug !== "console" ? slug : null, p_user: a.userId ?? null, p_email: a.email ?? null, p_ok: a.ok,
      p_reason: a.reason ?? null, p_ip: ip, p_ua: request.headers.get("user-agent"), p_country: request.headers.get("cf-ipcountry"),
      p_device: a.userId ? await currentDeviceName(a.userId) : null, p_provider: a.provider === "microsoft" ? "Microsoft" : a.provider === "zoho" ? "Zoho" : a.provider === "password" ? "Password" : a.provider === "fingerprint" ? "Fingerprint" : a.provider === "pin" ? "PIN" : "Google", p_kind: a.kind ?? null,
    } as never);
  } catch (e) { console.error("[access-log] sign-in", String(e).slice(0, 120)); }
}

/** An export, download, sensitive view or refusal by the signed-in person. */
export async function logAccess(kind: "export" | "download" | "view" | "refused", entity: string, label?: string | null, entityId?: string | number | null, detail?: Record<string, unknown>): Promise<void> {
  try {
    const supabase = await createClient();
    await supabase.rpc("log_access" as never, { p_kind: kind, p_entity: entity, p_entity_id: entityId == null ? null : String(entityId), p_label: label ?? null, p_detail: detail ?? null } as never);
  } catch (e) { console.error("[access-log]", kind, String(e).slice(0, 120)); }
}
