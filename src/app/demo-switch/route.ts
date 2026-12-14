import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { IS_SANDBOX_BUILD, sandboxReady, demoSwitchRows, type DemoSwitchRow } from "@/lib/sandbox";
import { sandboxSignIn } from "@/lib/sandbox-signin";
import { DEMO_COOKIE } from "@/lib/demo-switch-shared";

// The investor demo (eternity-plans/investor-demo.md), DEMO environment only: https://demo.campustwin.org lands here (the
// proxy sends every page of that address to it) and signs the visitor in as the default row (University, Vice Chancellor);
// the floating switcher on every page of every product links here with ?e=<edition>&p=<product>&r=<role>. No password, no
// second step, no device name. A 404 on live builds and on any database that is not the demo's (src/lib/sandbox.ts).
export const dynamic = "force-dynamic";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
const SUFFIX = process.env.NEXT_PUBLIC_HOST_SUFFIX || "";
const PRODUCT_HOSTS = new Set(["console", "finance", "hrms", "hr", "desk", "ops", "alumni", "placement"]);

/** The row asked for; otherwise the first role of that edition and product, of that edition, or the default. */
function pick(rows: DemoSwitchRow[], e: string | null, p: string | null, r: string | null): DemoSwitchRow | undefined {
  return rows.find((x) => x.edition === e && x.product === p && x.role === r)
    ?? rows.find((x) => x.edition === e && x.product === p)
    ?? rows.find((x) => x.edition === e && x.product === "campustwin")
    ?? rows.find((x) => x.default) ?? rows[0];
}

export async function GET(request: NextRequest) {
  if (!IS_SANDBOX_BUILD || !(await sandboxReady())) notFound();
  const q = request.nextUrl.searchParams;
  const row = pick(await demoSwitchRows(), q.get("e"), q.get("p"), q.get("r"));
  const fail = (msg: string) => new NextResponse(
    `<!doctype html><meta charset="utf-8"><title>Demo</title><body style="font:14px/1.5 system-ui;margin:48px auto;max-width:520px;color:#1f2328">` +
    `<p>${msg}</p><p><a href="/demo-switch">Try again</a></p></body>`,
    { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  if (!row) return fail("The demo has no accounts listed yet. Run demo.sh logins on the server.");

  const signed = await sandboxSignIn(row.email, PRODUCT_HOSTS.has(row.host) ? null : row.host);
  if ("error" in signed) return fail(signed.error);

  // what the switcher shows as chosen (not a secret: edition, product and role only)
  (await cookies()).set(DEMO_COOKIE, `${row.edition}.${row.product}.${row.role}`, {
    path: "/", sameSite: "lax", secure: true, maxAge: 7 * 86400,
    ...(request.nextUrl.hostname.endsWith("." + BASE) ? { domain: "." + BASE } : {}),
  });
  const path = row.path.startsWith("/") && !row.path.startsWith("//") ? row.path : "/";
  return NextResponse.redirect(`https://${row.host}${SUFFIX}.${BASE}${path}`, { status: 303, headers: { "cache-control": "no-store" } });
}
