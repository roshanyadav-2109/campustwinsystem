import { NextResponse, type NextRequest } from "next/server";
import { serviceClient } from "@/lib/service";
import { putObject, storageReady } from "@/lib/r2";
import { RESUME_MAX, resumeKey, sniffResume } from "@/lib/recruit";

// The public application. The organisation comes only from the address in the URL. The database
// function does the real checks (consent, limits, one application per person per post); this only
// reads the form, checks the file by its first bytes, and stores it in private storage.
const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const text = (f: FormData, k: string, max: number) => String(f.get(k) ?? "").trim().slice(0, max);

export async function POST(request: NextRequest, { params }: { params: Promise<{ sub: string }> }) {
  const { sub } = await params;
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(sub)) return json({ error: "This careers page is not available." }, 404);
  if (Number(request.headers.get("content-length") ?? 0) > RESUME_MAX + 200_000) return json({ error: "The resume can be up to 3 MB." }, 413);

  let f: FormData;
  try { f = await request.formData(); } catch { return json({ error: "The form could not be read." }, 400); }
  const opening = Number(text(f, "opening", 20));
  if (!Number.isInteger(opening) || opening <= 0) return json({ error: "Choose a post." }, 400);

  const file = f.get("resume");
  let bytes: ArrayBuffer | null = null;
  let type = "";
  if (file instanceof File && file.size > 0) {
    if (file.size > RESUME_MAX) return json({ error: "The resume can be up to 3 MB." }, 413);
    bytes = await file.arrayBuffer();
    type = sniffResume(new Uint8Array(bytes, 0, Math.min(16, bytes.byteLength))) ?? "";
    if (!type) return json({ error: "Please upload your resume as a PDF or Word file." }, 400);
    if (!storageReady()) return json({ error: "Resume upload is not available right now. You can apply without one." }, 503);
  }

  const db = serviceClient("hr");
  const { data: page } = await db.rpc("public_careers", { p_sub: sub });
  if (!page?.org_id) return json({ error: "This careers page is not available." }, 404);
  const key = bytes ? resumeKey(page.org_id as string, type) : null;
  const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const exp = text(f, "experience", 6);

  const { data, error } = await db.rpc("public_apply", {
    p_sub: sub, p_opening: opening, p_name: text(f, "name", 160), p_email: text(f, "email", 220), p_phone: text(f, "phone", 30) || null,
    p_employer: text(f, "employer", 160) || null, p_exp: exp && !Number.isNaN(Number(exp)) ? Number(exp) : null,
    p_qual: text(f, "qualification", 210) || null, p_cover: text(f, "cover", 2100) || null, p_consent: f.get("consent") === "on",
    p_ip: ip, p_resume_key: key, p_resume_type: bytes ? type : null, p_resume_size: bytes ? bytes.byteLength : null, p_trap: text(f, "website", 200) || null,
  });
  if (error || !data) return json({ error: "Your application could not be saved. Please try again." }, 500);
  if (data.error) return json({ error: String(data.error) }, 400);
  // The reference for the status page. When nothing is stored a look-alike comes back, so every screen is the same.
  const refFor = async (id: number | null) => ((await db.rpc("apply_ref", { p_application: id })).data as string | null) ?? null;
  if (data.trap) return json({ ok: true, ref: await refFor(null) });   // a robot filled the hidden field: look successful, store nothing

  // The same confirmation is shown whether or not this email had applied already (no application id
  // comes back then): nothing is stored and nothing is said about it.
  if (!data.application_id) return json({ ok: true, ref: await refFor(null) });
  if (key && bytes && !(await putObject(key, bytes, type))) {
    await db.rpc("public_apply_abort", { p_application: data.application_id });
    return json({ error: "Your resume could not be saved. Please try again." }, 502);
  }
  return json({ ok: true, ref: await refFor(data.application_id as number) });
}
