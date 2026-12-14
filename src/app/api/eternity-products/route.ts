import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Products this person can open at this institution, for the product switcher (public.link_switcher, 0563).
// The database uses the current campus; a signed-out caller gets an empty list.
export async function GET() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("link_switcher" as never, { p_product: "campustwin", p_org: null } as never);
  // The demo build (investor demo) shows only CampusTwin, Finance, HRMS, Alumni and Placement: no Operations, no Desk.
  const list = (Array.isArray(data) ? data : []) as { product?: string }[];
  const shown = process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" ? list.filter((i) => i.product !== "ops" && i.product !== "desk") : list;
  return NextResponse.json(shown, { headers: { "cache-control": "private, no-store" } });
}
