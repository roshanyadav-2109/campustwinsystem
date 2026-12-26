"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { getMyRecord } from "@/lib/my-record";
import { cityPoint, PRIVACY_FIELDS } from "@/lib/directory";
import { discardIssued, headObject, issuedTo, photoKeyBelongs, proofKeyBelongs } from "@/lib/r2";
import { deleteOrQueue } from "@/lib/r2-queue";
import type { ActionResult } from "@/components/action-form";

// Every action runs with the signed-in person's own session; row security and the database rules decide, these checks give clearer messages.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };
const https = (s: string) => !s || /^https:\/\/[^\s]+$/.test(s);

export async function saveProfile(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, memberId } = await getCtx();
  if (!memberId) return { error: "Your alumni record is not verified yet." };
  const linkedin = str(f, "linkedin_url");
  if (linkedin && !/^https:\/\/([a-z]{2,3}\.)?linkedin\.com\//.test(linkedin)) return { error: "The LinkedIn link should start with https://www.linkedin.com/" };
  const links: Record<string, string> = {};
  for (const k of ["github", "twitter", "instagram", "website"]) {
    const v = str(f, `link_${k}`);
    if (v && !https(v)) return { error: `The ${k} link must start with https://` };
    if (v) links[k] = v.slice(0, 200);
  }
  const bio = str(f, "bio"), headline = str(f, "headline");
  if (bio.length > 1500) return { error: "About you can be up to 1,500 characters." };
  const skills = [...new Set(str(f, "skills").split(",").map((s) => s.trim().slice(0, 40)).filter(Boolean))].slice(0, 20);
  const city = str(f, "city") || null;
  const pt = cityPoint(city);
  const workMode = str(f, "work_mode");
  const { error } = await db.from("member").update({
    programme: str(f, "programme") || null, company: str(f, "company") || null, job_title: str(f, "job_title") || null,
    higher_studies: str(f, "higher_studies") || null, city, country: str(f, "country") || "India", phone: str(f, "phone") || null,
    linkedin_url: linkedin || null, headline: headline || null, bio: bio || null, industry: str(f, "industry") || null,
    work_mode: ["onsite", "hybrid", "remote"].includes(workMode) ? workMode : null, skills, links, campus: str(f, "campus") || null,
    batch_label: str(f, "batch_label") || null,
    lat: pt?.lat ?? null, lng: pt?.lng ?? null,
    show_in_directory: f.get("show_in_directory") === "on", map_pin: f.get("map_pin") === "on" && !!pt,
  } as never).eq("org_id", org.id).eq("id", memberId);
  if (error) return { error: friendly(error.message) };
  // saving your own details counts as confirming them (1103)
  await loose(db).rpc("confirm_profile", { p_org: org.id });
  return done("Profile saved.");
}

export async function addCareer(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, memberId } = await getCtx();
  if (!memberId) return { error: "Your alumni record is not verified yet." };
  const company = str(f, "company");
  if (!company) return { error: "Add the company or organisation." };
  const from = str(f, "from_date"), to = str(f, "to_date"), current = f.get("is_current") === "on";
  const { error } = await loose(db).from("career").insert({
    org_id: org.id, member_id: memberId, company, title: str(f, "title") || null, industry: str(f, "industry") || null, city: str(f, "city") || null,
    country: str(f, "country") || null, from_date: from || null, to_date: current ? null : to || null, is_current: current,
  });
  return error ? { error: friendly(error.message) } : done("Added.");
}
export async function removeCareer(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).from("career").delete().eq("org_id", org.id).eq("id", Number(str(f, "id")));
  return error ? { error: friendly(error.message) } : done("Removed.");
}
export async function addStudy(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, memberId } = await getCtx();
  if (!memberId) return { error: "Your alumni record is not verified yet." };
  const institution = str(f, "institution"), year = str(f, "year");
  if (!institution) return { error: "Add the institution." };
  const { error } = await loose(db).from("study").insert({ org_id: org.id, member_id: memberId, institution, course: str(f, "course") || null, year: year ? Number(year) : null });
  return error ? { error: friendly(error.message) } : done("Added.");
}
export async function removeStudy(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).from("study").delete().eq("org_id", org.id).eq("id", Number(str(f, "id")));
  return error ? { error: friendly(error.message) } : done("Removed.");
}

export async function savePrivacy(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, memberId } = await getCtx();
  if (!memberId) return { error: "Your alumni record is not verified yet." };
  const levels = ["none", "batch", "chapter", "alumni", "public"];
  const rows = PRIVACY_FIELDS.map((p) => ({ org_id: org.id, member_id: memberId, field: p.field, visible_to: str(f, `p_${p.field}`), updated_at: new Date().toISOString() }))
    .filter((r) => levels.includes(r.visible_to));
  const { error } = await loose(db).from("privacy").upsert(rows, { onConflict: "member_id,field" });
  return error ? { error: friendly(error.message) } : done("Privacy choices saved.");
}

export async function confirmProfile(): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("confirm_profile", { p_org: org.id });
  return error ? { error: friendly(error.message) } : done("Thank you. Your details are marked as current.");
}

// Called by the upload box after the file reached private storage: check what really landed, then keep it.
export async function savePhoto(key: string): Promise<ActionResult> {
  const { db, org, memberId, userId } = await getCtx();
  if (!memberId) return { error: "Your alumni record is not verified yet." };
  const bad = async (m: string): Promise<ActionResult> => ({ error: m + (await discardIssued(key, userId)) });
  if (!photoKeyBelongs(key, org.id, memberId) || !(await issuedTo(key, userId))) return { error: "This upload is not valid. Try again." };
  const head = await headObject(key);
  if (!head || head.size <= 0 || head.size > 5 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(head.contentType)) return bad("The photo must be a JPEG, PNG or WebP image up to 5 MB.");
  const { data: old } = await loose(db).from("member").select("photo_key").eq("id", memberId).single();
  const { error } = await db.from("member").update({ photo_key: key } as never).eq("org_id", org.id).eq("id", memberId);
  if (error) return bad(friendly(error.message));
  if (old?.photo_key && old.photo_key !== key) await deleteOrQueue(db, org.id, old.photo_key);
  return done("Photo saved.");
}
export async function removePhoto(): Promise<ActionResult> {
  const { db, org, memberId } = await getCtx();
  if (!memberId) return { error: "Your alumni record is not verified yet." };
  const { data: old } = await loose(db).from("member").select("photo_key").eq("id", memberId).single();
  const { error } = await db.from("member").update({ photo_key: null } as never).eq("org_id", org.id).eq("id", memberId);
  if (error) return { error: friendly(error.message) };
  await deleteOrQueue(db, org.id, old?.photo_key);
  return done("Photo removed.");
}

// A document for the alumni office to check (a degree certificate or old ID card).
export async function addProof(key: string, mime: string, size: number, kind: string): Promise<ActionResult> {
  const { db, org, userId } = await getCtx();
  const me = await getMyRecord();
  if (!me) return { error: "Your alumni record is not linked to this login." };
  const bad = async (m: string): Promise<ActionResult> => ({ error: m + (await discardIssued(key, userId)) });
  if (!proofKeyBelongs(key, org.id, me.member_id) || !(await issuedTo(key, userId))) return { error: "This upload is not valid. Try again." };
  if (!["degree", "id_card", "other"].includes(kind)) return bad("Choose what the document is.");
  const head = await headObject(key);
  if (!head || head.size <= 0 || head.size > 10 * 1024 * 1024 || !/^(application\/pdf|image\/(jpeg|png|webp))$/.test(head.contentType)) return bad("The document must be a PDF or image up to 10 MB.");
  const { error } = await loose(db).from("proof").insert({ org_id: org.id, member_id: me.member_id, kind, r2_key: key, mime: head.contentType, bytes: head.size });
  if (error) return bad(friendly(error.message));
  void mime; void size;
  return done("Document sent to the alumni office.");
}

export async function saveHelp(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const kinds = f.getAll("help").map(String);
  const { error } = await loose(db).rpc("help_save", { p_org: org.id, p_kinds: kinds, p_note: str(f, "note") || null });
  return error ? { error: friendly(error.message) } : done(kinds.length ? "Saved. The alumni office can see this." : "Saved. You are not on the list.");
}
