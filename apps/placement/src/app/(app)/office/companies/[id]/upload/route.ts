import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { assertSafeKey, deleteObject, putObject, storageReady } from "@/lib/r2";

// MoU and other company files (package C). The server writes the file to the private bucket under placement/<org>/company/<id>/
// and records it (plc.company_file_add checks the person may change this company; the table checks the key prefix, type and size).
// A route, not a server action, because files up to 5 MB pass the 1 MB server-action body limit.
const TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
const MAX = 5 * 1024 * 1024;
const noStore = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { db, org, isStaff } = await getCtx();
  const company = Number((await ctx.params).id);
  const fail = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: noStore });
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== request.nextUrl.host) return fail("Not allowed.", 403);
  if (!isStaff) return fail("You do not have permission to do this.", 403);
  if (!storageReady()) return fail("File storage is not set up yet.");
  if (!Number.isInteger(company) || company <= 0) return fail("Company not found.", 404);
  if (Number(request.headers.get("content-length") ?? 0) > MAX + 64 * 1024) return fail("The file is larger than 5 MB.");
  let f: FormData;
  try { f = await request.formData(); } catch { return fail("The upload could not be read."); }
  const file = f.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Choose a file.");
  const ext = TYPES[file.type];
  if (!ext) return fail("Upload a PDF, JPEG or PNG file.");
  if (file.size > MAX) return fail("The file is larger than 5 MB.");
  const L = loose(db);
  const { data: can } = await L.from("company").select("id").eq("id", company).eq("org_id", org.id).maybeSingle();
  if (!can) return fail("Company not found.", 404);
  const key = `placement/${org.id}/company/${company}/${crypto.randomUUID()}.${ext}`;
  assertSafeKey(key);
  if (!(await putObject(key, await file.arrayBuffer(), file.type))) return fail("The file could not be stored. Please try again.", 502);
  const s = (k: string) => (typeof f.get(k) === "string" ? String(f.get(k)).trim() : "");
  const { error } = await L.rpc("company_file_add", {
    p_company: company, p_kind: s("kind") || "mou", p_title: (s("title") || file.name).slice(0, 200), p_key: key, p_type: file.type,
    p_size: file.size, p_valid_until: s("valid_until") || null,
  });
  if (error) {
    const r = await deleteObject(key);
    if (!r.ok) await L.rpc("company_file_purge_queue", { p_org: org.id, p_key: key, p_error: r.error ?? null });
    return fail(friendly(error.message));
  }
  return NextResponse.json({ ok: true }, { headers: noStore });
}
