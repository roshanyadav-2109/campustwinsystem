import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase";
import { serviceClient } from "@/lib/service";
import { ORG_COOKIE } from "@/lib/context";

// Where "Continue with Google / Microsoft" lands after a sign-up. The person is signed in now and the provider has
// confirmed their email; the organisation waiting for that email is created (once: a reload returns the same
// organisation), and they go to Home to start the placement cell.
export async function GET(request: NextRequest) {
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const email = (claims?.claims?.email as string | undefined)?.toLowerCase();
  if (!email) return NextResponse.redirect(new URL("/login?next=/signup/finish", request.url));

  const { data: org, error } = await serviceClient("plc").rpc("signup_finish", { p_email: email });
  if (error || !org) return NextResponse.redirect(new URL("/signup?error=expired", request.url));

  const res = NextResponse.redirect(new URL("/home", request.url));
  res.cookies.set(ORG_COOKIE, org as string, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  return res;
}
