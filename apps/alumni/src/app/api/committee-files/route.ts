import { NextResponse } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { presignGetNamed, presignPut, sealKey, storageReady } from "@/lib/r2";

// Minutes and resolution documents of a committee, in private storage. Upload: the office asks for a short-lived link (the database re-checks
// who may manage the committee when the record is saved). Download: a redirect to a short-lived link, only after the database says the person
// may read that record (office, current committee member, or a record marked public); every download is logged.
const TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const noStore = { "Cache-Control": "private, no-store" };

export async function POST(req: Request) {
  if (!storageReady()) return NextResponse.json({ error: "File storage is not set up yet." }, { status: 503, headers: noStore });
  let body: { committee?: number; contentType?: string; size?: number };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Bad request." }, { status: 400, headers: noStore }); }
  const { org, userId, isOfficeAdmin, hasAny } = await getCtx();
  if (!isOfficeAdmin && !hasAny(["chapter_admin"])) return NextResponse.json({ error: "Only the office can add documents." }, { status: 403, headers: noStore });
  const committee = Math.trunc(Number(body.committee)), size = Math.trunc(Number(body.size)), type = String(body.contentType ?? "");
  if (!(committee > 0)) return NextResponse.json({ error: "Bad request." }, { status: 400, headers: noStore });
  if (!TYPES[type]) return NextResponse.json({ error: "Use a PDF, JPEG, PNG or WebP file." }, { status: 400, headers: noStore });
  if (!(size > 0 && size <= 10 * 1024 * 1024)) return NextResponse.json({ error: "Documents can be up to 10 MB." }, { status: 400, headers: noStore });
  const key = await sealKey(`alumni/${org.id}/committee/${committee}/${crypto.randomUUID()}.${TYPES[type]}`, userId);
  return NextResponse.json({ key, url: await presignPut(key, type, size) }, { headers: noStore });
}

export async function GET(req: Request) {
  if (!storageReady()) return new NextResponse("Not available", { status: 503, headers: noStore });
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return new NextResponse("Not found", { status: 404, headers: noStore });
  const { db, org } = await getCtx();
  const { data: key } = await loose(db).rpc("committee_file", { p_org: org.id, p_id: id });
  if (!key) return new NextResponse("Not found", { status: 404, headers: noStore });
  return NextResponse.redirect(await presignGetNamed(String(key), `committee-record-${id}`, 120), { status: 302, headers: noStore });
}
