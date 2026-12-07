import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Opens an e-resource: the database function checks that this person may see it (audience, programme, switched on),
// counts the opening for the library's usage report (NAAC 4.2) and returns the link, which this sends them on to.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const back = new URL("/dashboard/library/eresources", request.url);
  const n = Number((await params).id);
  if (!Number.isInteger(n) || n <= 0) return NextResponse.redirect(back);
  const supabase = await createClient();
  const { data } = await supabase.rpc("opac_resource_open" as never, { p_id: n } as never);
  if (typeof data === "string" && /^https:\/\/\S+$/.test(data)) return NextResponse.redirect(data, 302);
  return NextResponse.redirect(back);
}
