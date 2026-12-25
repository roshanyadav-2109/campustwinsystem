"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession, getCurrentYear } from "@/lib/session";
import { tenantPrefixForSchool, announcementKey, presignPut, publicUrl, urlUnderPrefix } from "@/lib/r2";
import { untyped } from "@/lib/comms-db";
import { higherWords } from "@/i18n/translate";
import { choicesUsed, type NoticeChoices } from "@/lib/notice-types";
import { saveNoticeChoices } from "./notice-actions";
import { extOfMime, noticeType, NOTICE_MAX_BYTES, NOTICE_MAX_FILES, NOTICE_NAME_MAX, type NoticeUpload } from "@/lib/notice-files";

// Files go straight from the poster's browser to R2 (so a large photo never
// passes through our server), landing under this institution's own topological
// prefix (schools/<slug>/announcements or universities/<uni>/campuses/<campus>/…),
// so no tenant's files mix. Only staff can post.
export type UploadTicket =
  | { ok: true; uploadUrl: string; publicUrl: string }
  | { ok: false; error: string };

export async function signAnnouncementUpload(contentType: string): Promise<UploadTicket> {
  const session = await getSession();
  if (!session?.staffId) return { ok: false, error: "Only staff can add attachments." };
  const ext = extOfMime(contentType);
  if (!ext) return { ok: false, error: "Only pictures, PDF, Word, Excel and PowerPoint files can be attached." };
  const prefix = await tenantPrefixForSchool(session.schoolId);
  const key = announcementKey(prefix, contentType, ext);
  // the link takes only the type it was made for
  return { ok: true, uploadUrl: await presignPut(key, 300, contentType), publicUrl: publicUrl(key) };
}

// An announcement goes either to the whole school (principal/office only) or to
// any set of sections the poster picked — several classes at once, leaving out
// whichever sections they unticked.
export async function createAnnouncement(input: {
  title: string;
  body: string;
  audience: "school" | "sections";
  sectionIds?: number[];
  imageUrl?: string | null;
  files?: NoticeUpload[];
  choices?: NoticeChoices;
}) {
  const supabase = await createClient();
  const session = await getSession();
  if (!session?.staffId) return { ok: false, error: "Not permitted" };
  const year = await getCurrentYear();

  // Only a file that was just uploaded under THIS institution's own prefix is
  // kept — a tenant can't attach another tenant's file.
  const given = input.files ?? [];
  if (given.length > NOTICE_MAX_FILES) return { ok: false, error: `Attach up to ${NOTICE_MAX_FILES} files.` };
  let imageUrl: string | null = null;
  let files: NoticeUpload[] = [];
  if (given.length || input.imageUrl) {
    const prefix = await tenantPrefixForSchool(session.schoolId);
    if (given.length) {
      for (const f of given) {
        const url = String(f?.url ?? ""), name = String(f?.name ?? "").trim().slice(0, NOTICE_NAME_MAX), size = Number(f?.size);
        const type = noticeType(url);
        if (!urlUnderPrefix(url, `${prefix}/announcements`) || type?.kind !== f.kind || !(size > 0 && size <= NOTICE_MAX_BYTES))
          return { ok: false, error: `${name || "A file"} could not be attached.` };
        files.push({ url, name: name || `File.${type.ext}`, size, kind: type.kind });
      }
    } else {
      if (!urlUnderPrefix(input.imageUrl!, prefix)) return { ok: false, error: "That image could not be attached." };
      imageUrl = input.imageUrl!;
    }
  }

  let target: { scope: "school" | "section"; section_id: number | null; section_ids: number[] | null };
  if (input.audience === "school") {
    if (!session.isAdminScope) return { ok: false, error: higherWords("Only the principal or office can post to the whole school.", session.school.edition) };
    target = { scope: "school", section_id: null, section_ids: null };
  } else {
    const ids = [...new Set((input.sectionIds ?? []).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) return { ok: false, error: "Choose at least one class or section." };
    // One section keeps the classic single-section shape; several use the list.
    target = { scope: "section", section_id: ids[0], section_ids: ids.length > 1 ? ids : null };
  }

  const wantExtras = !!input.choices && choicesUsed(input.choices);
  const row = {
    title: input.title,
    body: input.body,
    scope: target.scope,
    section_id: target.section_id,
    academic_year_id: year?.id ?? null,
    created_by: session.staffId,
    // The new columns are only written when used, so a plain notice still
    // saves on a database that has not had migration 0032 yet.
    ...(target.section_ids ? { section_ids: target.section_ids } : {}),
  };
  // the new notice's number is only asked for when extras were picked, so a plain notice posts exactly as before
  const post = async (more: { image_url?: string; files?: NoticeUpload[] }): Promise<{ data: { id: number } | null; error: { message: string; code?: string } | null }> => {
    const ins = untyped(supabase).schema("comms").from("announcement").insert({ ...row, ...more });
    return wantExtras ? await ins.select("id").single() : { data: null, error: (await ins).error };
  };
  let { data: made, error } = await post(files.length ? { files } : imageUrl ? { image_url: imageUrl } : {});
  // a database without 1061 has no files column: one picture still goes in the old place
  if (error && files.length && (error.code === "PGRST204" || error.code === "42703")) {
    if (files.length > 1 || files[0].kind !== "image") return { ok: false, error: "Only one picture can be attached just now. Remove the other files and post again." };
    ({ data: made, error } = await post({ image_url: files[0].url }));
    files = [];
  }
  if (error) return { ok: false, error: error.message };
  // label, reactions, comments and poll (migration 0994), saved against the new notice
  if (wantExtras && made?.id) {
    const r = await saveNoticeChoices(Number(made.id), input.choices!);
    if (!r.ok) { revalidatePath("/dashboard/announcements"); return { ok: false, error: `The notice is posted, but its extras were not saved: ${r.error}` }; }
  }
  revalidatePath("/dashboard/announcements");
  revalidatePath("/dashboard");
  return { ok: true };
}
