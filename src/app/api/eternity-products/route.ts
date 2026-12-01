import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Products this person can open at this institution, for the product switcher (public.link_switcher, 0563).
// The database uses the current campus; a signed-out caller gets an empty list.
export async function GET() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("link_switcher" as never, { p_product: "campustwin", p_org: null } as never);
  return NextResponse.json(Array.isArray(data) ? data : [], { headers: { "cache-control": "private, no-store" } });
}
