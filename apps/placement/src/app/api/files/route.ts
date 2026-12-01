import { NextResponse } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { presignGetNamed, presignPut, sealKey, storageReady, studentFileKey, type FileKind } from "@/lib/r2";

// Private files of Eternity Placement. Nothing is public.
// POST: a short-lived upload link, made after checking who is asking. Students upload for themselves; the office (in scope, checked
//   again by the database when the file is saved) may upload a document for a student. Keys are sealed to the person for 30 minutes.
// GET ?kind=&id=: a redirect to a short-lived download link, made only after the database says the person may read the file
//   (plc.<kind>_key functions; staff and recruiter downloads are logged there). Other packages add a kind by creating
//   plc.<kind>_key(p_org uuid, p_id bigint) returns text (the storage key, or null), see lib/files.ts fileUrl().
const noStore = { "Cache-Control": "private, no-store" };
const RULES: Record<FileKind, { types: string[]; max: number; label: string }> = {
  cred: { types: ["application/pdf", "image/jpeg", "image/png"], max: 5 * 1024 * 1024, label: "Documents must be a PDF, JPEG or PNG up to 5 MB." },
  photo: { types: ["image/jpeg", "image/png", "image/webp"], max: 1024 * 1024, label: "Photos must be a JPEG, PNG or WebP image up to 1 MB." },
  resume: { types: ["application/pdf"], max: 2 * 1024 * 1024, label: "Resumes must be a PDF up to 2 MB." },
};

export async function POST(req: Request) {
  if (!storageReady()) return NextResponse.json({ error: "File storage is not set up yet." }, { status: 503, headers: noStore });
  let body: { kind?: string; contentType?: string; size?: number; student?: number };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Bad request." }, { status: 400, headers: noStore }); }
  const ctx = await getCtx();
  if (ctx.readOnly) return NextResponse.json({ error: "The plan has ended; files cannot be added." }, { status: 403, headers: noStore });
  const kind = body.kind as FileKind;
  const rule = RULES[kind];
  if (!rule) return NextResponse.json({ error: "Bad request." }, { status: 400, headers: noStore });
  const type = String(body.contentType ?? "");
  const size = Math.trunc(Number(body.size));
  if (!rule.types.includes(type) || !(size > 0 && size <= rule.max)) return NextResponse.json({ error: rule.label }, { status: 400, headers: noStore });

  let student = ctx.studentId;
  const asked = Number(body.student);
  if (Number.isInteger(asked) && asked > 0 && asked !== ctx.studentId) {
    // office uploading a document for a student: only documents, only a student this person can see
    if (kind !== "cred" || !(ctx.isStaff || ctx.isFaculty)) return NextResponse.json({ error: "Not allowed." }, { status: 403, headers: noStore });
    const { data } = await loose(ctx.db).from("student").select("id").eq("org_id", ctx.org.id).eq("id", asked).maybeSingle();
    if (!data) return NextResponse.json({ error: "Student not found." }, { status: 404, headers: noStore });
    student = asked;
  }
  if (!student) return NextResponse.json({ error: "Your student record is not linked to this login." }, { status: 403, headers: noStore });
  const key = await sealKey(studentFileKey(kind, ctx.org.id, student, type), ctx.userId);
  return NextResponse.json({ key, url: await presignPut(key, type, size) }, { headers: noStore });
}

const KIND_RPC: Record<string, string> = { credential: "credential_key", resume_file: "resume_file_key", photo: "photo_key" };

export async function GET(req: Request) {
  if (!storageReady()) return new NextResponse("Not available", { status: 503, headers: noStore });
  const u = new URL(req.url);
  const kind = u.searchParams.get("kind") ?? "";
  const id = Number(u.searchParams.get("id"));
  if (!/^[a-z][a-z_]{2,30}$/.test(kind) || !Number.isInteger(id) || id <= 0) return new NextResponse("Not found", { status: 404, headers: noStore });
  const { db, org } = await getCtx();
  const fn = KIND_RPC[kind] ?? `${kind}_key`;
  const args = kind === "photo" ? { p_org: org.id, p_student: id } : { p_org: org.id, p_id: id };
  const call = kind === "credential" ? { p_org: org.id, p_credential: id } : args;
  const { data, error } = await loose(db).rpc(fn, call);
  const key = !error && typeof data === "string" ? data : null;
  // a key from any function must belong to this organisation
  if (!key || !key.startsWith(`placement/${org.id}/`)) return new NextResponse("Not found", { status: 404, headers: noStore });
  const ext = key.slice(key.lastIndexOf(".") + 1);
  const url = await presignGetNamed(key, `${kind}-${id}.${ext}`, kind === "photo" ? 300 : 120);
  return NextResponse.redirect(url, { status: 302, headers: noStore });
}
