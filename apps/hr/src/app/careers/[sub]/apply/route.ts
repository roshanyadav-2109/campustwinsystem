import { NextResponse, type NextRequest } from "next/server";
import { serviceClient } from "@/lib/service";
import { deleteObject, putObject, storageReady } from "@/lib/r2";
import { RESUME_MAX, resumeKey, sniffResume } from "@/lib/recruit";
import { ANSWER_FILE_MAX, cleanSrc, sniffAnswerFile, type PublicForm } from "@/lib/apply-form";
import { humanCheck } from "@/lib/turnstile";

// The public application. The organisation comes only from the address in the URL. The database
// function does the real checks (consent, limits, one application per person per post, the post's own form and
// its knockout rules); this only reads the form, checks each file by its first bytes, and stores them in private storage.
const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const text = (f: FormData, k: string, max: number) => String(f.get(k) ?? "").trim().slice(0, max);
const BODY_MAX = RESUME_MAX + 3 * ANSWER_FILE_MAX + 300_000;

export async function POST(request: NextRequest, { params }: { params: Promise<{ sub: string }> }) {
  const { sub } = await params;
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(sub)) return json({ error: "This careers page is not available." }, 404);
  if (Number(request.headers.get("content-length") ?? 0) > BODY_MAX) return json({ error: "The files are too large." }, 413);

  let f: FormData;
  try { f = await request.formData(); } catch { return json({ error: "The form could not be read." }, 400); }
  const notHuman = await humanCheck(f);
  if (notHuman) return json({ error: notHuman }, 403);
  const opening = Number(text(f, "opening", 20));
  if (!Number.isInteger(opening) || opening <= 0) return json({ error: "Choose a post." }, 400);

  const db = serviceClient("hr");
  const { data: page } = await db.rpc("public_careers", { p_sub: sub });
  if (!page?.org_id) return json({ error: "This careers page is not available." }, 404);
  const org = page.org_id as string;

  // resume
  const file = f.get("resume");
  const uploads: { key: string; bytes: ArrayBuffer; type: string }[] = [];
  let resume: { key: string; type: string; size: number } | null = null;
  if (file instanceof File && file.size > 0) {
    if (file.size > RESUME_MAX) return json({ error: "The resume can be up to 3 MB." }, 413);
    const bytes = await file.arrayBuffer();
    const type = sniffResume(new Uint8Array(bytes, 0, Math.min(16, bytes.byteLength))) ?? "";
    if (!type) return json({ error: "Please upload your resume as a PDF or Word file." }, 400);
    resume = { key: resumeKey(org, type), type, size: bytes.byteLength };
    uploads.push({ key: resume.key, bytes, type });
  }

  // the post's own form: its questions decide which answers and files are read
  const { data: form } = await db.rpc("public_form", { p_sub: sub, p_opening: opening });
  const pf = (form ?? { published: false }) as PublicForm;
  const answers: Record<string, unknown>[] = [];
  if (pf.published) {
    for (const q of pf.questions ?? []) {
      if (q.kind === "file") {
        const af = f.get(`f_${q.id}`);
        if (af instanceof File && af.size > 0) {
          if (af.size > ANSWER_FILE_MAX) return json({ error: `The file for "${q.label}" can be up to 5 MB.` }, 413);
          const bytes = await af.arrayBuffer();
          const type = sniffAnswerFile(new Uint8Array(bytes, 0, Math.min(16, bytes.byteLength)));
          if (!type) return json({ error: `The file for "${q.label}" must be a PDF, Word, JPEG or PNG file.` }, 400);
          const key = resumeKey(org, type);
          uploads.push({ key, bytes, type });
          answers.push({ q: q.id, fk: key, ft: type, fs: bytes.byteLength });
        }
      } else if (q.kind === "multi") {
        answers.push({ q: q.id, v: f.getAll(`q_${q.id}`).map((x) => String(x).slice(0, 200)).slice(0, 30) });
      } else {
        answers.push({ q: q.id, v: String(f.get(`q_${q.id}`) ?? "").slice(0, 3100) });
      }
    }
  }
  if (uploads.length && !storageReady()) return json({ error: "File upload is not available right now. You can apply without files if they are not required." }, 503);

  const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const exp = text(f, "experience", 6);

  const { data, error } = await db.rpc("public_apply", {
    p_sub: sub, p_opening: opening, p_name: text(f, "name", 160), p_email: text(f, "email", 220), p_phone: text(f, "phone", 30) || null,
    p_employer: text(f, "employer", 160) || null, p_exp: exp && !Number.isNaN(Number(exp)) ? Number(exp) : null,
    p_qual: text(f, "qualification", 210) || null, p_cover: text(f, "cover", 2100) || null, p_consent: f.get("consent") === "on",
    p_ip: ip, p_resume_key: resume?.key ?? null, p_resume_type: resume?.type ?? null, p_resume_size: resume?.size ?? null, p_trap: text(f, "website", 200) || null,
    p_src: cleanSrc(text(f, "src", 60)), p_answers: pf.published ? answers : null,
  });
  if (error || !data) return json({ error: "Your application could not be saved. Please try again." }, 500);
  if (data.error) return json({ error: String(data.error) }, 400);
  // The reference for the status page. When nothing is stored a look-alike comes back, so every screen is the same.
  const refFor = async (id: number | null) => ((await db.rpc("apply_ref", { p_application: id })).data as string | null) ?? null;
  if (data.trap) return json({ ok: true, ref: await refFor(null) });   // a robot filled the hidden field: look successful, store nothing

  // The same confirmation is shown whether or not this email had applied already (no application id
  // comes back then): nothing is stored and nothing is said about it. An automatic "not taken forward" looks the same too.
  if (!data.application_id) return json({ ok: true, ref: await refFor(null) });
  const stored: string[] = [];
  for (const u of uploads) {
    if (!(await putObject(u.key, u.bytes, u.type))) {
      await db.rpc("public_apply_abort", { p_application: data.application_id });
      for (const k of stored) await deleteObject(k);
      return json({ error: "Your files could not be saved. Please try again." }, 502);
    }
    stored.push(u.key);
  }
  return json({ ok: true, ref: await refFor(data.application_id as number) });
}
