import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Files on homework, kept in CampusTwin storage (the private bucket), in the institution's own Google Drive,
// or (for a student's or parent's hand-in, 0235) in that person's own Google Drive. The browser uploads straight
// to the storage; these helpers start an upload, check what landed, open and remove files. The database decides
// who may add, see or remove a file (0233, 0235).

export type FileKind = "pdf" | "word" | "excel" | "powerpoint" | "text" | "image" | "video" | "audio" | "zip";
export type Provider = "r2" | "gdrive" | "gdrive_personal";
export type FilePolicy = {
  storage: "campustwin" | "google_drive";
  kinds: Record<FileKind, { on: boolean; mb: number }>;
  max_files: number;
  teacher_files: boolean;
  student_files: boolean;
};
export type StudentPolicy = { student_storage: "institution" | "own_drive"; keep_copy_after_check: boolean };
/** Where a file sits, as the page shows it: the school's storage or the student's own Drive, and whether it is still there. */
export type FilePlace = { personal: boolean; problem: "removed" | "disconnected" | null; schoolCopy: boolean };
export type HomeworkFile = { id: number; student_id: number | null; name: string; mime: string; kind: FileKind; size: number; created_at: string; can_remove: boolean; place: FilePlace; removed?: string };

type PathPiece = { label: string; key: string };
type Begun = { id: number; provider: Provider; school_id: number; kind: FileKind; path: PathPiece[] };
export type BeginResult = { ok: true; id: number; provider: Provider; uploadUrl: string } | { ok: false; error: string };
export type Done = { ok: true } | { ok: false; error: string };
/** One stored file as the database row holds it (enough to delete its bytes wherever they are). */
export type StoredFile = { provider: string; ref: string | null; school_id: number; owner_user?: string | null; copy_ref?: string | null };

const EXT: Record<string, string> = {
  "application/pdf": "pdf", "application/msword": "doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.oasis.opendocument.text": "odt", "application/rtf": "rtf", "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx", "application/vnd.oasis.opendocument.spreadsheet": "ods",
  "text/csv": "csv", "application/vnd.ms-powerpoint": "ppt", "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/vnd.oasis.opendocument.presentation": "odp", "text/plain": "txt", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  "image/heic": "heic", "image/heif": "heif", "image/gif": "gif", "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm",
  "video/x-matroska": "mkv", "video/3gpp": "3gp", "video/x-msvideo": "avi", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a",
  "audio/wav": "wav", "audio/x-wav": "wav", "audio/ogg": "ogg", "audio/webm": "weba", "audio/aac": "aac", "application/zip": "zip",
  "application/x-zip-compressed": "zip", "application/x-7z-compressed": "7z", "application/vnd.rar": "rar", "application/x-rar-compressed": "rar",
};
const baseMime = (m: string) => (m || "").split(";")[0].trim().toLowerCase();
const plain = (e: { code?: string; message?: string } | null, fallback: string) =>
  e?.code === "P0001" && e.message ? e.message : fallback;

export async function getFilePolicy(): Promise<FilePolicy | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("file_policy_get" as never);
  return (data as FilePolicy | null) ?? null;
}

export async function getStudentPolicy(): Promise<StudentPolicy | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("file_student_policy_get" as never);
  return (data as StudentPolicy | null) ?? null;
}

/** The signed-in person's own Drive, for the line above their uploader. */
export async function getMyDrive(): Promise<{ connected: boolean; email?: string; broken?: boolean }> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_drive_status" as never);
  const r = ((data ?? []) as { connected: boolean; google_email: string; status: string }[])[0];
  if (!r) return { connected: false };
  return r.connected ? { connected: true, email: r.google_email } : { connected: false, email: r.google_email, broken: true };
}

// Where each listed file sits, read on the server for rows the database already let this person see.
async function placesOf(ids: number[]): Promise<Map<number, FilePlace>> {
  const out = new Map<number, FilePlace>();
  if (!ids.length) return out;
  const admin = createAdminClient();
  const { data } = await admin.from("homework_file" as never).select("id, provider, owner_user, missing_at, copy_ref").in("id", ids);
  const rows = (data ?? []) as { id: number; provider: Provider; owner_user: string | null; missing_at: string | null; copy_ref: string | null }[];
  const owners = [...new Set(rows.filter((r) => r.provider === "gdrive_personal" && r.owner_user).map((r) => r.owner_user!))];
  const ok = new Set<string>();
  if (owners.length) {
    const { data: c } = await admin.from("personal_drive_connection" as never).select("user_id, status").in("user_id", owners);
    for (const x of (c ?? []) as { user_id: string; status: string }[]) if (x.status === "ok") ok.add(x.user_id);
  }
  for (const r of rows) {
    const personal = r.provider === "gdrive_personal";
    out.set(Number(r.id), {
      personal,
      problem: !personal ? null : r.missing_at ? "removed" : r.owner_user && ok.has(r.owner_user) ? null : "disconnected",
      schoolCopy: !!r.copy_ref,
    });
  }
  return out;
}
const NO_PLACE: FilePlace = { personal: false, problem: null, schoolCopy: false };

export async function listHomeworkFiles(homeworkId: number, studentId: number | null = null): Promise<HomeworkFile[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("homework_files" as never, { p_homework: homeworkId, p_student: studentId } as never);
  const rows = (data ?? []) as HomeworkFile[];
  const [places, gone] = await Promise.all([placesOf(rows.map((f) => Number(f.id))),
    supabase.rpc("homework_files_removed" as never, { p_homework: homeworkId, p_student: studentId } as never)]);
  return [...rows.map((f) => ({ ...f, id: Number(f.id), student_id: f.student_id == null ? null : Number(f.student_id), size: Number(f.size), place: places.get(Number(f.id)) ?? NO_PLACE })),
    ...((gone.data ?? []) as RemovedRow[]).map(removedFile)];
}

// A file the institution deleted: still listed (name, size) so people know it was there.
type RemovedRow = { homework_id?: number; id: number; student_id: number | null; name: string; kind: FileKind; size: number; removed_at: string; reason: string };
const removedFile = (r: RemovedRow): HomeworkFile => ({ id: Number(r.id), student_id: r.student_id == null ? null : Number(r.student_id), name: r.name, mime: "",
  kind: r.kind, size: Number(r.size), created_at: r.removed_at, can_remove: false, place: NO_PLACE, removed: r.reason || "Deleted by administrator" });

/** Start one upload. Returns the address the browser sends the file's bytes to. */
export async function beginHomeworkUpload(homeworkId: number, studentId: number | null, name: string, mime: string, size: number, origin: string, retried = false): Promise<BeginResult> {
  const type = baseMime(mime);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("homework_file_begin" as never,
    { p_homework: homeworkId, p_student: studentId, p_name: name, p_mime: type, p_size: size } as never);
  if (error || !data) return { ok: false, error: plain(error, "Could not start the upload. Please try again.") };
  const b = data as Begun;
  const admin = createAdminClient();
  const abandon = () => admin.rpc("homework_file_abandon" as never, { p_id: b.id } as never);
  const { tenantPrefixForSchool, presignPrivatePut, keySegment } = await import("@/lib/r2");
  // the key a file has in CampusTwin storage, following the same tree as the folders
  const r2Key = async (pieces: PathPiece[]) => [await tenantPrefixForSchool(Number(b.school_id)), ...pieces.map((p) => keySegment(p.key) || "x"),
    `${crypto.randomUUID()}.${EXT[type] ?? "bin"}`].join("/");

  if (b.provider === "r2") {
    const key = await r2Key(b.path);
    const { error: e2 } = await admin.rpc("homework_file_target" as never, { p_id: b.id, p_ref: key, p_folder: null } as never);
    if (e2) { await abandon(); return { ok: false, error: "Could not start the upload. Please try again." }; }
    return { ok: true, id: b.id, provider: "r2", uploadUrl: await presignPrivatePut(key, 3600) };
  }

  const gd = await import("@/lib/gdrive");
  if (b.provider === "gdrive_personal") {
    const { data: row } = await admin.from("homework_file" as never).select("owner_user").eq("id", b.id).maybeSingle();
    const owner = (row as { owner_user: string | null } | null)?.owner_user;
    try {
      if (!owner) throw new gd.DriveBroken(gd.PERSONAL_BROKEN);
      const { uploadUrl, folderId } = await gd.personalStartUpload(owner, b.path.map((p) => p.label), name, type, size, origin);
      // a school copy, if one is kept after checking, goes where a school-storage hand-in would: .../Submissions/<student>/
      const [child, ...mid] = b.path;
      const copyKey = await r2Key([...mid, { label: "Submissions", key: "submissions" }, child]);
      await admin.rpc("homework_file_target" as never, { p_id: b.id, p_ref: null, p_folder: folderId } as never);
      await admin.from("homework_file" as never).update({ copy_key: copyKey } as never).eq("id", b.id);
      return { ok: true, id: b.id, provider: "gdrive_personal", uploadUrl };
    } catch (e) {
      await abandon();
      // their Drive was disconnected: it is now marked so, and the same upload goes to school storage instead
      if (e instanceof gd.DriveBroken && !retried) return beginHomeworkUpload(homeworkId, studentId, name, mime, size, origin, true);
      return { ok: false, error: e instanceof Error && e.message.length < 200 ? e.message : "Google Drive did not accept the upload. Please try again." };
    }
  }

  try {
    const st = await gd.driveStatus(Number(b.school_id));
    if (!st.connected) { await abandon(); return { ok: false, error: st.broken ?? "Google Drive is not connected yet. Ask the office to connect it in Settings → Files." }; }
    const { uploadUrl, folderId } = await gd.driveStartUpload(Number(b.school_id), b.path.map((p) => p.label), name, type, size, origin);
    await admin.rpc("homework_file_target" as never, { p_id: b.id, p_ref: null, p_folder: folderId } as never);
    return { ok: true, id: b.id, provider: "gdrive", uploadUrl };
  } catch (e) {
    await abandon();
    return { ok: false, error: e instanceof Error && e.message.length < 200 ? e.message : "Google Drive did not accept the upload. Please try again." };
  }
}

/** The browser has sent the bytes: check what landed (size, type, place) and mark it ready, or remove it. */
export async function confirmHomeworkUpload(id: number, driveFileId?: string | null): Promise<Done> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("homework_file_pending" as never, { p_id: id } as never);
  const row = ((data ?? []) as { provider: Provider; ref: string | null; folder_ref: string | null; school_id: number }[])[0];
  if (!row) return { ok: false, error: "This upload has expired. Please try again." };
  const admin = createAdminClient();
  const school = Number(row.school_id);
  const abandon = () => admin.rpc("homework_file_abandon" as never, { p_id: id } as never);
  const note = (checksum: string | null | undefined) =>
    checksum ? admin.from("homework_file" as never).update({ checksum } as never).eq("id", id) : Promise.resolve();

  if (row.provider === "r2") {
    const { headPrivate, deletePrivate } = await import("@/lib/r2");
    if (!row.ref) { await abandon(); return { ok: false, error: "The upload did not start. Please try again." }; }
    const got = await headPrivate(row.ref);
    if (!got) { await abandon(); return { ok: false, error: "The file did not arrive. Please try again." }; }
    const { data: why } = await admin.rpc("homework_file_ready" as never, { p_id: id, p_ref: row.ref, p_real_size: got.size, p_mime: got.contentType } as never);
    if (why) { await deletePrivate(row.ref); await abandon(); return { ok: false, error: String(why) }; }
    await note(got.etag);
    return { ok: true };
  }

  const fileId = (driveFileId ?? "").trim();
  const gd = await import("@/lib/gdrive");

  if (row.provider === "gdrive_personal") {
    const { data: o } = await admin.from("homework_file" as never).select("owner_user").eq("id", id).maybeSingle();
    const owner = (o as { owner_user: string | null } | null)?.owner_user;
    const meta = owner && fileId ? await gd.personalFileCheck(owner, fileId).catch(() => null) : null;
    if (!meta || typeof meta === "string" || !row.folder_ref || !meta.parents.includes(row.folder_ref)) {
      if (owner && meta && typeof meta !== "string") await gd.personalDelete(owner, fileId);
      await abandon();
      return { ok: false, error: meta === "broken" ? gd.PERSONAL_BROKEN : "The file did not reach the right folder in your Google Drive. Please try again." };
    }
    const { data: why } = await admin.rpc("homework_file_ready" as never, { p_id: id, p_ref: fileId, p_real_size: meta.size, p_mime: meta.mimeType } as never);
    if (why) { await gd.personalDelete(owner!, fileId); await abandon(); return { ok: false, error: String(why) }; }
    await note(meta.md5);
    return { ok: true };
  }

  const meta = fileId ? await gd.driveFileMeta(school, fileId) : null;
  if (!meta || !row.folder_ref || !meta.parents.includes(row.folder_ref)) {
    if (meta) await gd.driveDelete(school, fileId);
    await abandon();
    return { ok: false, error: "The file did not reach the right Google Drive folder. Please try again." };
  }
  const { data: why } = await admin.rpc("homework_file_ready" as never, { p_id: id, p_ref: fileId, p_real_size: meta.size, p_mime: meta.mimeType } as never);
  if (why) { await gd.driveDelete(school, fileId); await abandon(); return { ok: false, error: String(why) }; }
  await note(meta.md5);
  return { ok: true };
}

/** Delete one file's stored bytes wherever they are (and its school copy). Never throws. */
export async function deleteHomeworkFileObject(row: StoredFile): Promise<void> {
  try {
    if (row.provider === "r2" && row.ref) { const { deletePrivate } = await import("@/lib/r2"); await deletePrivate(row.ref); }
    else if (row.provider === "gdrive" && row.ref) { const { driveDelete } = await import("@/lib/gdrive"); await driveDelete(Number(row.school_id), row.ref); }
    else if (row.provider === "gdrive_personal" && row.ref && row.owner_user) { const { personalDelete } = await import("@/lib/gdrive"); await personalDelete(row.owner_user, row.ref); }
    if (row.copy_ref) { const { deletePrivate } = await import("@/lib/r2"); await deletePrivate(row.copy_ref); }
  } catch { /* best effort */ }
}

/** Delete the stored bytes of files already taken off the database. */
export async function deleteStored(files: StoredFile[]): Promise<void> {
  await Promise.all(files.map(deleteHomeworkFileObject));
}

const STORED_COLUMNS = "provider, ref, school_id, owner_user, copy_ref";

export async function removeHomeworkFile(id: number): Promise<Done> {
  // read where it is first (the database's own check below decides whether it may go)
  const { data: before } = await createAdminClient().from("homework_file" as never).select(STORED_COLUMNS).eq("id", id).maybeSingle();
  const supabase = await createClient();
  const { error } = await supabase.rpc("homework_file_remove" as never, { p_id: id } as never);
  if (error) return { ok: false, error: plain(error, "Could not remove the file.") };
  if (before) await deleteHomeworkFileObject(before as StoredFile);
  return { ok: true };
}

/** The stored files of a homework, read before it is deleted so their bytes can be removed afterwards. */
export async function storedFilesOf(homeworkId: number): Promise<StoredFile[]> {
  const { data } = await createAdminClient().from("homework_file" as never).select(STORED_COLUMNS).eq("homework_id", homeworkId);
  return (data ?? []) as StoredFile[];
}

/** Files of many homework at once, grouped by homework (for a student's list). */
export async function listFilesMany(homeworkIds: number[], studentId: number | null): Promise<Map<number, HomeworkFile[]>> {
  const out = new Map<number, HomeworkFile[]>();
  if (!homeworkIds.length) return out;
  const supabase = await createClient();
  const { data } = await supabase.rpc("homework_files_many" as never, { p_ids: homeworkIds, p_student: studentId } as never);
  const rows = (data ?? []) as (HomeworkFile & { homework_id: number })[];
  const [places, gone] = await Promise.all([placesOf(rows.map((f) => Number(f.id))),
    supabase.rpc("homework_files_removed_many" as never, { p_ids: homeworkIds, p_student: studentId } as never)]);
  for (const f of rows) {
    const hid = Number(f.homework_id);
    out.set(hid, [...(out.get(hid) ?? []), { ...f, id: Number(f.id), student_id: f.student_id == null ? null : Number(f.student_id), size: Number(f.size), place: places.get(Number(f.id)) ?? NO_PLACE }]);
  }
  for (const r of (gone.data ?? []) as RemovedRow[]) {
    const hid = Number(r.homework_id);
    out.set(hid, [...(out.get(hid) ?? []), removedFile(r)]);
  }
  return out;
}

// ---- opening a file ----

const disposition = (name: string, download: boolean) => {
  const safe = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${download ? "attachment" : "inline"}; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(name)}`;
};
const gone = (text: string) => new Response(text, { status: 410, headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" } });

/** Open one file for the signed-in person (the database checks they may), wherever it is kept. */
export async function openHomeworkFile(id: number, range: string | null, download: boolean): Promise<Response> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("homework_file_get" as never, { p_id: id } as never);
  const f = ((data ?? []) as { provider: Provider; ref: string | null; school_id: number; name: string; mime: string }[])[0];
  if (!f?.ref) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  const { presignGetNamed } = await import("@/lib/r2");
  const fromR2 = async (key: string) => new Response(null, { status: 302, headers: {
    Location: await presignGetNamed(key, f.name, download, /^(video|audio)\//.test(f.mime) && !download ? 1800 : 60),
    "Cache-Control": "private, no-store",
  } });
  if (f.provider === "r2") return fromR2(f.ref);

  const gd = await import("@/lib/gdrive");
  const named = (res: Response) => {
    if (res.ok || res.status === 206) {
      res.headers.set("Cache-Control", "private, no-store");
      res.headers.set("Content-Disposition", disposition(f.name, download));
    }
    return res;
  };
  if (f.provider === "gdrive") return named(await gd.driveStream(Number(f.school_id), f.ref, range));

  // in a student's own Drive: if it is gone (deleted, in the bin) or their Drive is disconnected, the school copy is used when there is one
  const admin = createAdminClient();
  const { data: extra } = await admin.from("homework_file" as never).select("owner_user, copy_ref, missing_at").eq("id", id).maybeSingle();
  const x = (extra ?? {}) as { owner_user?: string | null; copy_ref?: string | null; missing_at?: string | null };
  const fallback = async (why: "removed" | "disconnected") => {
    if (why === "removed" && !x.missing_at) await admin.from("homework_file" as never).update({ missing_at: new Date().toISOString() } as never).eq("id", id);
    if (x.copy_ref) return fromR2(x.copy_ref);
    return gone(why === "removed" ? "This file was removed from the student's Google Drive." : "The student's Google Drive is disconnected, so this file can't be opened now.");
  };
  if (!x.owner_user) return fallback("disconnected");
  // a range request (video seeking) streams straight away; a first open checks the file is still there
  if (!range) {
    const check = await gd.personalFileCheck(x.owner_user, f.ref).catch(() => null);
    if (check === "broken") return fallback("disconnected");
    if (check === "missing") return fallback("removed");
  }
  try {
    const res = await gd.personalStream(x.owner_user, f.ref, range);
    if (res.status === 404) return fallback("removed");
    if (!res.ok && res.status !== 206) return x.copy_ref ? fromR2(x.copy_ref) : res;
    return named(res);
  } catch (e) {
    if (e instanceof gd.DriveBroken) return fallback("disconnected");
    throw e;
  }
}

// ---- keeping a school copy once the teacher has checked a hand-in ----

/** Copy each file of this hand-in that sits in the student's own Drive into school storage (when the institution keeps copies). */
export async function keepSchoolCopies(submissionId: number): Promise<void> {
  const admin = createAdminClient();
  const { data: sub } = await admin.from("homework_submission" as never).select("homework_id, student_id").eq("id", submissionId).maybeSingle();
  const s = sub as { homework_id: number; student_id: number } | null;
  if (!s) return;
  const { data: rows } = await admin.from("homework_file" as never)
    .select("id, school_id, ref, owner_user, copy_key, size, mime").eq("homework_id", s.homework_id).eq("student_id", s.student_id)
    .eq("provider", "gdrive_personal").eq("status", "ready").is("copy_ref", null);
  const files = (rows ?? []) as { id: number; school_id: number; ref: string | null; owner_user: string | null; copy_key: string | null; size: number; mime: string }[];
  if (!files.length) return;
  const { data: pol } = await admin.from("file_policy" as never).select("keep_copy_after_check").eq("school_id", files[0].school_id).maybeSingle();
  if ((pol as { keep_copy_after_check?: boolean } | null)?.keep_copy_after_check === false) return;
  const gd = await import("@/lib/gdrive");
  const { putPrivate, headPrivate, deletePrivate } = await import("@/lib/r2");
  for (const f of files) {
    if (!f.ref || !f.owner_user || !f.copy_key) continue;
    try {
      const check = await gd.personalFileCheck(f.owner_user, f.ref);
      if (check === "missing") { await admin.from("homework_file" as never).update({ missing_at: new Date().toISOString() } as never).eq("id", f.id); continue; }
      if (check === "broken") continue;
      const res = await gd.personalStream(f.owner_user, f.ref, null);
      if (!res.ok || !res.body) continue;
      const size = Number(check.size || f.size);
      const sent = await putPrivate(f.copy_key, res.body, size, check.mimeType || f.mime);
      const got = sent ? await headPrivate(f.copy_key) : null;
      if (!got || got.size !== size) { await deletePrivate(f.copy_key); continue; }
      // the fingerprint noted at hand-in stays as it was, so a later change in their Drive still shows
      await admin.from("homework_file" as never).update({ copy_ref: f.copy_key } as never).eq("id", f.id);
    } catch { /* tried again the next time this hand-in is checked */ }
  }
}
