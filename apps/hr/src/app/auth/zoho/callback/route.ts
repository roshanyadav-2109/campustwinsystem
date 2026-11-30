import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { serviceClient } from "@/lib/service";
import { ZOHO_DCS, zohoAccounts, zohoApi } from "@/lib/accounting";

export async function GET(request: NextRequest) {
  const ctx = await getCtx();
  const back = (e: string) => { const r = NextResponse.redirect(new URL(`/payroll/accounting?zoho=${e}`, request.url)); r.cookies.delete({ name: "zoho_oauth", path: "/auth/zoho" }); return r; };
  let c: { state: string; org: string; dc: string; redirect: string } | null = null;
  try { c = JSON.parse(request.cookies.get("zoho_oauth")?.value ?? "null"); } catch { c = null; }
  const u = request.nextUrl.searchParams;
  if (!c || !u.get("state") || u.get("state") !== c.state || c.org !== ctx.org.id || !(ZOHO_DCS as readonly string[]).includes(c.dc)) return back("state");
  const code = u.get("code");
  if (!code) return back("refused");
  const { data: may } = await loose(ctx.db).rpc("acct_zoho_may_connect", { p_org: ctx.org.id });
  if (may !== true) return back("denied");
  try {
    const t = await (await fetch(`${zohoAccounts(c.dc)}/oauth/v2/token`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: process.env.ZOHO_CLIENT_ID ?? "", client_secret: process.env.ZOHO_CLIENT_SECRET ?? "", redirect_uri: c.redirect }),
    })).json();
    if (!t.access_token || !t.refresh_token) return back("token");
    const o = await (await fetch(`${zohoApi(c.dc)}/organizations`, { headers: { Authorization: `Zoho-oauthtoken ${t.access_token}` } })).json();
    const list = (Array.isArray(o.organizations) ? o.organizations : []) as { organization_id: string; name: string; is_default_org?: boolean }[];
    const org = list.find((x) => x.is_default_org) ?? list[0];
    if (!org) return back("noorg");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (serviceClient("hr") as any).rpc("acct_svc_zoho_store", {
      p_org: ctx.org.id, p_refresh: t.refresh_token, p_access: t.access_token, p_expires: new Date(Date.now() + (Number(t.expires_in) || 3600) * 1000).toISOString(),
      p_dc: c.dc, p_zoho_org: String(org.organization_id), p_zoho_name: org.name,
    });
    if (error) return back("save");
    return back("connected");
  } catch {
    return back("failed");
  }
}
