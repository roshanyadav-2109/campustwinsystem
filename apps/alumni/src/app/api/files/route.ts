import { NextResponse } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { getMyRecord } from "@/lib/my-record";
import { photoKey, proofKey, presignGetNamed, presignPut, sealKey, storageReady } from "@/lib/r2";

// Private files for the alumni network: profile photos and proof documents. Nothing is public. Uploads go straight from the browser to a
// short-lived signed link made here after checking who is asking; downloads are redirects to a short-lived signed link made after the
// database says the person may see the file (photo: the alumnus's privacy choice; proof: the owner or the office, logged for staff).
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PROOF_TYPES = ["application/pdf", ...PHOTO_TYPES];
const noStore = { "Cache-Control": "private, no-store" };

export async function POST(req: Request) {
  if (!storageReady()) return NextResponse.json({ error: "File storage is not set up yet." }, { status: 503, headers: noStore });
  let body: { kind?: string; contentType?: string; size?: number };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Bad request." }, { status: 400, headers: noStore }); }
  const { org, userId } = await getCtx();
  const me = await getMyRecord();
  if (!me) return NextResponse.json({ error: "Your alumni record is not linked to this login." }, { status: 403, headers: noStore });
  const size = Math.trunc(Number(body.size));
  const type = String(body.contentType ?? "");
  if (body.kind === "photo") {
    if (me.status !== "verified") return NextResponse.json({ error: "You can add a photo once you are verified." }, { status: 403, headers: noStore });
    if (!PHOTO_TYPES.includes(type)) return NextResponse.json({ error: "Use a JPEG, PNG or WebP image." }, { status: 400, headers: noStore });
    if (!(size > 0 && size <= 5 * 1024 * 1024)) return NextResponse.json({ error: "Photos can be up to 5 MB." }, { status: 400, headers: noStore });
    const key = await sealKey(photoKey(org.id, me.member_id, type), userId);
    return NextResponse.json({ key, url: await presignPut(key, type, size) }, { headers: noStore });
  }
  if (body.kind === "proof") {
    if (!PROOF_TYPES.includes(type)) return NextResponse.json({ error: "Use a PDF, JPEG, PNG or WebP file." }, { status: 400, headers: noStore });
    if (!(size > 0 && size <= 10 * 1024 * 1024)) return NextResponse.json({ error: "Documents can be up to 10 MB." }, { status: 400, headers: noStore });
    const key = await sealKey(proofKey(org.id, me.member_id, type), userId);
    return NextResponse.json({ key, url: await presignPut(key, type, size) }, { headers: noStore });
  }
  return NextResponse.json({ error: "Bad request." }, { status: 400, headers: noStore });
}

export async function GET(req: Request) {
  if (!storageReady()) return new NextResponse("Not available", { status: 503, headers: noStore });
  const u = new URL(req.url);
  const kind = u.searchParams.get("kind");
  const id = Number(u.searchParams.get("id") ?? u.searchParams.get("member"));
  if (!Number.isInteger(id) || id <= 0) return new NextResponse("Not found", { status: 404, headers: noStore });
  const { db, org } = await getCtx();
  let key: string | null = null;
  if (kind === "photo") {
    const { data } = await loose(db).rpc("profile_view", { p_org: org.id, p_member: id });
    key = (data?.photo_key as string | undefined) ?? null;
  } else if (kind === "proof") {
    const { data } = await loose(db).rpc("proof_access", { p_org: org.id, p_proof: id });
    key = (data as string | null) ?? null;
  }
  if (!key) return new NextResponse("Not found", { status: 404, headers: noStore });
  const url = await presignGetNamed(key, kind === "photo" ? "photo" : `document-${id}`, kind === "photo" ? 300 : 120);
  return NextResponse.redirect(url, { status: 302, headers: noStore });
}
