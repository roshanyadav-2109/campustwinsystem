import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { callOn } from "@/lib/voice";
import { createClient } from "@/lib/supabase/server";
import { openAt } from "@/lib/tutor";

// Opens the source of an answer at its page or minute (1176). The database checks again that this person may see it.
export async function GET(req: Request) {
  const s = await getSession(), u = new URL(req.url), id = Number(u.searchParams.get("id")), none = () => new NextResponse("This is not available.", { status: 404 });
  if (!s || !Number.isSafeInteger(id) || id < 1 || !(await callOn(s))) return none();
  const { data } = await (await createClient()).rpc("tutor_open" as never, { p_id: id } as never), t = data as unknown as { key: string | null; link: string | null } | null;
  if (!t?.key && !t?.link) return none();
  const url = t.key ? await (await import("@/lib/r2")).presignGet(t.key).catch(() => null) : t.link;
  return url ? new NextResponse(null, { status: 302, headers: { location: openAt(url, (u.searchParams.get("at") ?? "").slice(0, 60)), "cache-control": "no-store", "referrer-policy": "no-referrer" } }) : none();
}
