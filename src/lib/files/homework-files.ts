import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Files on homework, kept in CampusTwin storage (the private bucket), in the institution's own Google Drive or
// OneDrive, or (for a student's or parent's hand-in, 0235, 0238) in that person's own Google Drive or OneDrive.
// The browser uploads straight to the storage; these helpers start an upload, check what landed, open and remove
// files. The database decides who may add, see or remove a file (0233, 0235, 0238).

export type FileKind = "pdf" | "word" | "excel" | "powerpoint" | "text" | "image" | "video" | "audio" | "zip";
export type Provider = "r2" | "gdrive" | "gdrive_personal" | "onedrive" | "onedrive_personal";
const PERSONAL: Provider[] = ["gdrive_personal", "onedrive_personal"];
const isPersonal = (p: string): p is "gdrive_personal" | "onedrive_personal" => (PERSONAL as string[]).includes(p);
export type FilePolicy = {
  storage: "campustwin" | "google_drive" | "microsoft_onedrive";
  kinds: Record<FileKind, { on: boolean; mb: number }>;
  max_files: number;
  teacher_files: boolean;
  student_files: boolean;
};
export type StudentPolicy = { student_storage: "institution" | "own_drive"; keep_copy_after_check: boolean };
/** Where a file sits, as the page shows it: the school's storage or the student's own Drive (Google or OneDrive),
 *  and whether it is still there. */
export type FilePlace = { personal: boolean; drive?: "google" | "microsoft"; problem: "removed" | "disconnected" | null; schoolCopy: boolean };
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

// ---- the Drives, Google and Microsoft, behind one shape ----

type Meta = { size: number; mimeType: string; parents: string[]; checksum: string | null };
type SchoolDrive = {
  label: string;
  notConnected: string;
  status(school: number): Promise<{ connected: boolean; broken?: string }>;
  start(school: number, path: string[], name: string, mime: string, size: number, origin: string): Promise<{ uploadUrl: string; folderId: string }>;
  meta(school: number, ref: string): Promise<Meta | null>;
  stream(school: number, ref: string, range: string | null): Promise<Response>;
  del(school: number, ref: string): Promise<void>;
};
type PersonalDrive = {
  label: string;
  brokenText: string;
  start(owner: string, path: string[], name: string, mime: string, size: number, origin: string): Promise<{ uploadUrl: string; folderId: string }>;
  check(owner: string, ref: string): Promise<Meta | "missing" | "broken">;
  stream(owner: string, ref: string, range: string | null): Promise<Response>;
  del(owner: string, ref: string): Promise<void>;
  isBroken(e: unknown): boolean;
};

async function schoolDrive(p: "gdrive" | "onedrive"): Promise<SchoolDrive> {
  if (p === "gdrive") {
    const gd = await import("@/lib/gdrive");
    return {
      label: "Google Drive", notConnected: "Google Drive is not connected yet. Ask the office to connect it in Settings → Files.",
      status: gd.driveStatus, start: gd.driveStartUpload,
      meta: async (s, r) => { const m = await gd.driveFileMeta(s, r); return m ? { size: m.size, mimeType: m.mimeType, parents: m.parents, checksum: m.md5 } : null; },
      stream: gd.driveStream, del: gd.driveDelete,
    };
  }
  const od = await import("@/lib/onedrive");
  return {
    label: "OneDrive", notConnected: "OneDrive is not connected yet. Ask the office to connect it in Settings → Files.",
    status: od.odStatus, start: (s, path, name, _mime, size) => od.odStartUpload(s, path, name, size),
    meta: od.odFileMeta, stream: od.odStream, del: od.odDelete,
  };
}

async function personalDrive(p: "gdrive_personal" | "onedrive_personal"): Promise<PersonalDrive> {
  if (p === "gdrive_personal") {
    const gd = await import("@/lib/gdrive");
    return {
      label: "Google Drive", brokenText: gd.PERSONAL_BROKEN, start: gd.personalStartUpload,
      check: async (o, r) => { const m = await gd.personalFileCheck(o, r); return typeof m === "string" ? m : { size: m.size, mimeType: m.mimeType, parents: m.parents, checksum: m.md5 }; },
      stream: gd.personalStream, del: gd.personalDelete, isBroken: (e) => e instanceof gd.DriveBroken,
    };
  }
  const od = await import("@/lib/onedrive");
  return {
    label: "OneDrive", brokenText: od.OD_PERSONAL_BROKEN, start: (o, path, name, _mime, size) => od.odPersonalStartUpload(o, path, name, size),
    check: od.odPersonalFileCheck, stream: od.odPersonalStream, del: od.odPersonalDelete, isBroken: (e) => e instanceof od.OneDriveBroken,
  };
}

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

export type MyDriveState = { connected: boolean; email?: string; broken?: boolean };
/** The signed-in person's own Drives and how they signed in, for the line above their uploader. A Microsoft sign-in
 *  is offered only OneDrive, a Google sign-in only Google Drive; an email sign-in is offered both. */
export async function getMyDrives(): Promise<{ google: MyDriveState; microsoft: MyDriveState; signin: "google" | "microsoft" | "email" | null }> {
  const supabase = await createClient();
  const [g, m, how] = await Promise.all([
    supabase.rpc("my_drive_status" as never),
    supabase.rpc("my_ms_drive_status" as never),
    supabase.rpc("my_signin_provider" as never),
  ]);
  const gr = ((g.data ?? []) as { connected: boolean; google_email: string }[])[0];
  const mr = ((m.data ?? []) as { connected: boolean; ms_email: string }[])[0];
  const state = (r: { connected: boolean } | undefined, email?: string): MyDriveState =>
    !r ? { connected: false } : r.connected ? { connected: true, email } : { connected: false, email, broken: true };
  const signin = how.data as string | null;
  return {
    google: state(gr, gr?.google_email), microsoft: state(mr, mr?.ms_email),
    signin: signin === "google" || signin === "microsoft" || signin === "email" ? signin : null,
  };
}
/** The signed-in person's own Google Drive (kept for older callers). */
export async function getMyDrive(): Promise<MyDriveState> {
  return (await getMyDrives()).google;
}

// Where each listed file sits, read on the server for rows the database already let this person see.
async function placesOf(ids: number[]): Promise<Map<number, FilePlace>> {
  const out = new Map<number, FilePlace>();
  if (!ids.length) return out;
  const admin = createAdminClient();
  const { data } = await admin.schema("acad" as never).from("homework_file" as never).select("id, provider, owner_user, missing_at, copy_ref").in("id", ids);
  const rows = (data ?? []) as { id: number; provider: Provider; owner_user: string | null; missing_at: string | null; copy_ref: string | null }[];
  const ownersOf = (p: Provider) => [...new Set(rows.filter((r) => r.provider === p && r.owner_user).map((r) => r.owner_user!))];
  const okG = new Set<string>(), okM = new Set<string>();
  const gOwners = ownersOf("gdrive_personal"), mOwners = ownersOf("onedrive_personal");
  const [gc, mc] = await Promise.all([
    gOwners.length ? admin.from("personal_drive_connection" as never).select("user_id, status").in("user_id", gOwners) : Promise.resolve({ data: [] }),
    mOwners.length ? admin.from("personal_ms_connection" as never).select("user_id, status").in("user_id", mOwners) : Promise.resolve({ data: [] }),
  ]);
  for (const x of (gc.data ?? []) as { user_id: string; status: string }[]) if (x.status === "ok") okG.add(x.user_id);
  for (const x of (mc.data ?? []) as { user_id: string; status: string }[]) if (x.status === "ok") okM.add(x.user_id);
  for (const r of rows) {
    const personal = isPersonal(r.provider);
    const ok = r.provider === "onedrive_personal" ? okM : okG;
    out.set(Number(r.id), {
      personal,
      drive: r.provider === "onedrive_personal" || r.provider === "onedrive" ? "microsoft" : r.provider === "r2" ? undefined : "google",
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

  if (isPersonal(b.provider)) {
    const drive = await personalDrive(b.provider);
    const { data: row } = await admin.schema("acad" as never).from("homework_file" as never).select("owner_user").eq("id", b.id).maybeSingle();
    const owner = (row as { owner_user: string | null } | null)?.owner_user;
    try {
      if (!owner) throw Object.assign(new Error(drive.brokenText), { broken: true });
      const { uploadUrl, folderId } = await drive.start(owner, b.path.map((p) => p.label), name, type, size, origin);
      // a school copy, if one is kept after checking, goes where a school-storage hand-in would: .../Submissions/<student>/
      const [child, ...mid] = b.path;
      const copyKey = await r2Key([...mid, { label: "Submissions", key: "submissions" }, child]);
      await admin.rpc("homework_file_target" as never, { p_id: b.id, p_ref: null, p_folder: folderId } as never);
      await admin.schema("acad" as never).from("homework_file" as never).update({ copy_key: copyKey } as never).eq("id", b.id);
      return { ok: true, id: b.id, provider: b.provider, uploadUrl };
    } catch (e) {
      await abandon();
      // their Drive was disconnected: it is now marked so, and the same upload goes to school storage instead
      if ((drive.isBroken(e) || (e as { broken?: boolean })?.broken) && !retried) return beginHomeworkUpload(homeworkId, studentId, name, mime, size, origin, true);
      return { ok: false, error: e instanceof Error && e.message.length < 200 ? e.message : `${drive.label} did not accept the upload. Please try again.` };
    }
  }

  const drive = await schoolDrive(b.provider);
  try {
    const st = await drive.status(Number(b.school_id));
    if (!st.connected) { await abandon(); return { ok: false, error: st.broken ?? drive.notConnected }; }
    const { uploadUrl, folderId } = await drive.start(Number(b.school_id), b.path.map((p) => p.label), name, type, size, origin);
    await admin.rpc("homework_file_target" as never, { p_id: b.id, p_ref: null, p_folder: folderId } as never);
    return { ok: true, id: b.id, provider: b.provider, uploadUrl };
  } catch (e) {
    await abandon();
    return { ok: false, error: e instanceof Error && e.message.length < 200 ? e.message : `${drive.label} did not accept the upload. Please try again.` };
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
    checksum ? admin.schema("acad" as never).from("homework_file" as never).update({ checksum } as never).eq("id", id) : Promise.resolve();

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

  if (isPersonal(row.provider)) {
    const drive = await personalDrive(row.provider);
    const { data: o } = await admin.schema("acad" as never).from("homework_file" as never).select("owner_user").eq("id", id).maybeSingle();
    const owner = (o as { owner_user: string | null } | null)?.owner_user;
    const meta = owner && fileId ? await drive.check(owner, fileId).catch(() => null) : null;
    if (!meta || typeof meta === "string" || !row.folder_ref || !meta.parents.includes(row.folder_ref)) {
      if (owner && meta && typeof meta !== "string") await drive.del(owner, fileId);
      await abandon();
      return { ok: false, error: meta === "broken" ? drive.brokenText : `The file did not reach the right folder in your ${drive.label}. Please try again.` };
    }
    const { data: why } = await admin.rpc("homework_file_ready" as never, { p_id: id, p_ref: fileId, p_real_size: meta.size, p_mime: meta.mimeType } as never);
    if (why) { await drive.del(owner!, fileId); await abandon(); return { ok: false, error: String(why) }; }
    await note(meta.checksum);
    return { ok: true };
  }

  const drive = await schoolDrive(row.provider);
  const meta = fileId ? await drive.meta(school, fileId).catch(() => null) : null;
  if (!meta || !row.folder_ref || !meta.parents.includes(row.folder_ref)) {
    if (meta) await drive.del(school, fileId);
    await abandon();
    return { ok: false, error: `The file did not reach the right ${drive.label} folder. Please try again.` };
  }
  const { data: why } = await admin.rpc("homework_file_ready" as never, { p_id: id, p_ref: fileId, p_real_size: meta.size, p_mime: meta.mimeType } as never);
  if (why) { await drive.del(school, fileId); await abandon(); return { ok: false, error: String(why) }; }
  await note(meta.checksum);
  return { ok: true };
}

/** Delete one file's stored bytes wherever they are (and its school copy). Never throws. */
export async function deleteHomeworkFileObject(row: StoredFile): Promise<void> {
  try {
    if (row.provider === "r2" && row.ref) { const { deletePrivate } = await import("@/lib/r2"); await deletePrivate(row.ref); }
    else if ((row.provider === "gdrive" || row.provider === "onedrive") && row.ref) await (await schoolDrive(row.provider)).del(Number(row.school_id), row.ref);
    else if (isPersonal(row.provider) && row.ref && row.owner_user) await (await personalDrive(row.provider)).del(row.owner_user, row.ref);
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
  const { data: before } = await createAdminClient().schema("acad" as never).from("homework_file" as never).select(STORED_COLUMNS).eq("id", id).maybeSingle();
  const supabase = await createClient();
  const { error } = await supabase.rpc("homework_file_remove" as never, { p_id: id } as never);
  if (error) return { ok: false, error: plain(error, "Could not remove the file.") };
  if (before) await deleteHomeworkFileObject(before as StoredFile);
  return { ok: true };
}

/** The stored files of a homework, read before it is deleted so their bytes can be removed afterwards. */
export async function storedFilesOf(homeworkId: number): Promise<StoredFile[]> {
  const { data } = await createAdminClient().schema("acad" as never).from("homework_file" as never).select(STORED_COLUMNS).eq("homework_id", homeworkId);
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

  const named = (res: Response) => {
    if (res.ok || res.status === 206) {
      res.headers.set("Cache-Control", "private, no-store");
      res.headers.set("Content-Disposition", disposition(f.name, download));
    }
    return res;
  };
  if (f.provider === "gdrive" || f.provider === "onedrive") return named(await (await schoolDrive(f.provider)).stream(Number(f.school_id), f.ref, range));
  if (!isPersonal(f.provider)) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

  // in a student's own Drive: if it is gone (deleted, in the bin) or their Drive is disconnected, the school copy is used when there is one
  const drive = await personalDrive(f.provider);
  const admin = createAdminClient();
  const { data: extra } = await admin.schema("acad" as never).from("homework_file" as never).select("owner_user, copy_ref, missing_at").eq("id", id).maybeSingle();
  const x = (extra ?? {}) as { owner_user?: string | null; copy_ref?: string | null; missing_at?: string | null };
  const fallback = async (why: "removed" | "disconnected") => {
    if (why === "removed" && !x.missing_at) await admin.schema("acad" as never).from("homework_file" as never).update({ missing_at: new Date().toISOString() } as never).eq("id", id);
    if (x.copy_ref) return fromR2(x.copy_ref);
    return gone(why === "removed" ? `This file was removed from the student's ${drive.label}.` : `The student's ${drive.label} is disconnected, so this file can't be opened now.`);
  };
  if (!x.owner_user) return fallback("disconnected");
  // a range request (video seeking) streams straight away; a first open checks the file is still there
  if (!range) {
    const check = await drive.check(x.owner_user, f.ref).catch(() => null);
    if (check === "broken") return fallback("disconnected");
    if (check === "missing") return fallback("removed");
  }
  try {
    const res = await drive.stream(x.owner_user, f.ref, range);
    if (res.status === 404) return fallback("removed");
    if (!res.ok && res.status !== 206) return x.copy_ref ? fromR2(x.copy_ref) : res;
    return named(res);
  } catch (e) {
    if (drive.isBroken(e)) return fallback("disconnected");
    throw e;
  }
}

// ---- keeping a school copy once the teacher has checked a hand-in ----

/** Copy each file of this hand-in that sits in the student's own Drive into school storage (when the institution keeps copies). */
export async function keepSchoolCopies(submissionId: number): Promise<void> {
  const admin = createAdminClient();
  const { data: sub } = await admin.schema("acad" as never).from("homework_submission" as never).select("homework_id, student_id").eq("id", submissionId).maybeSingle();
  const s = sub as { homework_id: number; student_id: number } | null;
  if (!s) return;
  const { data: rows } = await admin.schema("acad" as never).from("homework_file" as never)
    .select("id, school_id, provider, ref, owner_user, copy_key, size, mime").eq("homework_id", s.homework_id).eq("student_id", s.student_id)
    .in("provider", PERSONAL).eq("status", "ready").is("copy_ref", null);
  const files = (rows ?? []) as { id: number; school_id: number; provider: "gdrive_personal" | "onedrive_personal"; ref: string | null; owner_user: string | null; copy_key: string | null; size: number; mime: string }[];
  if (!files.length) return;
  const { data: pol } = await admin.from("file_policy" as never).select("keep_copy_after_check").eq("school_id", files[0].school_id).maybeSingle();
  if ((pol as { keep_copy_after_check?: boolean } | null)?.keep_copy_after_check === false) return;
  const { putPrivate, headPrivate, deletePrivate } = await import("@/lib/r2");
  for (const f of files) {
    if (!f.ref || !f.owner_user || !f.copy_key) continue;
    try {
      const drive = await personalDrive(f.provider);
      const check = await drive.check(f.owner_user, f.ref);
      if (check === "missing") { await admin.schema("acad" as never).from("homework_file" as never).update({ missing_at: new Date().toISOString() } as never).eq("id", f.id); continue; }
      if (check === "broken") continue;
      const res = await drive.stream(f.owner_user, f.ref, null);
      if (!res.ok || !res.body) continue;
      const size = Number(check.size || f.size);
      const sent = await putPrivate(f.copy_key, res.body, size, check.mimeType || f.mime);
      const got = sent ? await headPrivate(f.copy_key) : null;
      if (!got || got.size !== size) { await deletePrivate(f.copy_key); continue; }
      // the fingerprint noted at hand-in stays as it was, so a later change in their Drive still shows
      await admin.schema("acad" as never).from("homework_file" as never).update({ copy_ref: f.copy_key } as never).eq("id", f.id);
    } catch { /* tried again the next time this hand-in is checked */ }
  }
}
