import { NextResponse } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { presignGetNamed, presignPut, sealKey, storageReady } from "@/lib/r2";

// Private photos for yearbooks and event albums. Nothing is public. Uploads go from the browser to a short-lived signed link made here after the
// database confirms the person may add to that album; downloads are redirects to a short-lived signed link made after the database
// says the person may see that photo (approved and in the batch / registered for the event, or the author, or an organiser).
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const noStore = { "Cache-Control": "private, no-store" };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers: noStore });

export async function POST(req: Request) {
  if (!storageReady()) return fail("File storage is not set up yet.", 503);
  let b: { scope?: string; id?: number; contentType?: string; size?: number };
  try { b = await req.json(); } catch { return fail("Bad request.", 400); }
  const { db, org, memberId, userId } = await getCtx();
  if (!memberId) return fail("Only verified alumni can add photos.", 403);
  const type = String(b.contentType ?? ""); const size = Math.trunc(Number(b.size)); const id = Math.trunc(Number(b.id));
  if (!TYPES[type]) return fail("Use a JPEG, PNG or WebP image.", 400);
  if (!(size > 0 && size <= 5 * 1024 * 1024)) return fail("Photos can be up to 5 MB.", 400);
  if (!(id > 0)) return fail("Bad request.", 400);
  if (b.scope === "event") {
    const { data: mine } = await loose(db).from("registration").select("id").eq("event_id", id).eq("member_id", memberId).eq("status", "confirmed").limit(1);
    const { data: admin } = await loose(db).rpc("event_meeting_info", { p_event: id });
    if (!mine?.length && !admin) return fail("Only people registered for this event can add photos.", 403);
  } else if (b.scope === "yearbook") {
    const { data: batch } = await loose(db).rpc("_my_batch", { p_org: org.id });
    if (batch !== id) return fail("You can add photos to your own batch's yearbook.", 403);
  } else return fail("Bad request.", 400);
  const key = await sealKey(`alumni/${org.id}/album/${b.scope}/${id}/${memberId}/${crypto.randomUUID()}.${TYPES[type]}`, userId);
  return NextResponse.json({ key, url: await presignPut(key, type, size) }, { headers: noStore });
}

export async function GET(req: Request) {
  if (!storageReady()) return new NextResponse("Not available", { status: 503, headers: noStore });
  const u = new URL(req.url);
  const id = Number(u.searchParams.get("id"));
  const kind = u.searchParams.get("kind");
  if (!Number.isInteger(id) || id <= 0 || (kind !== "event" && kind !== "yearbook")) return new NextResponse("Not found", { status: 404, headers: noStore });
  const { db } = await getCtx();
  const { data } = await loose(db).rpc(kind === "event" ? "event_photo_key" : "yearbook_photo_key", { p_id: id });
  if (!data || typeof data !== "string") return new NextResponse("Not found", { status: 404, headers: noStore });
  return NextResponse.redirect(await presignGetNamed(data, "photo", 300), { status: 302, headers: noStore });
}
