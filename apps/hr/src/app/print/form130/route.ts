import { NextResponse, type NextRequest } from "next/server";

// The picker on the Statutory page sends the employee code here; the certificate itself lives at /print/form130/(code).
export function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const code = (q.get("employee") ?? "").trim();
  const fy = q.get("fy") ?? "";
  const url = request.nextUrl.clone();
  url.search = "";
  if (!code || code.length > 40) { url.pathname = "/statutory"; return NextResponse.redirect(url); }
  url.pathname = `/print/${q.get("part") === "a" ? "form130a" : "form130"}/${encodeURIComponent(code)}`;
  if (/^\d{4}-04-01$/.test(fy)) url.searchParams.set("fy", fy);
  return NextResponse.redirect(url);
}
