import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Files on homework, kept either in CampusTwin storage (the private bucket) or in
// the institution's own Google Drive. The browser uploads straight to the
// storage; these helpers start an upload, check what landed and remove files.
// The database (0233) decides who may add, see or remove a file.

export type FileKind = "pdf" | "word" | "excel" | "powerpoint" | "text" | "image" | "video" | "audio" | "zip";
export type FilePolicy = {
  storage: "campustwin" | "google_drive";
  kinds: Record<FileKind, { on: boolean; mb: number }>;
  max_files: number;
  teacher_files: boolean;
  student_files: boolean;
};
export type HomeworkFile = { id: number; student_id: number | null; name: string; mime: string; kind: FileKind; size: number; created_at: string; can_remove: boolean };

type PathPiece = { label: string; key: string };
type Begun = { id: number; provider: "r2" | "gdrive"; school_id: number; kind: FileKind; path: PathPiece[] };
export type BeginResult = { ok: true; id: number; provider: "r2" | "gdrive"; uploadUrl: string } | { ok: false; error: string };
export type Done = { ok: true } | { ok: false; error: string };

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

export async function listHomeworkFiles(homeworkId: number, studentId: number | null = null): Promise<HomeworkFile[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("homework_files" as never, { p_homework: homeworkId, p_student: studentId } as never);
  return ((data ?? []) as HomeworkFile[]).map((f) => ({ ...f, id: Number(f.id), student_id: f.student_id == null ? null : Number(f.student_id), size: Number(f.size) }));
}

/** Start one upload. Returns the address the browser sends the file's bytes to. */
export async function beginHomeworkUpload(homeworkId: number, studentId: number | null, name: string, mime: string, size: number, origin: string): Promise<BeginResult> {
  const type = baseMime(mime);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("homework_file_begin" as never,
    { p_homework: homeworkId, p_student: studentId, p_name: name, p_mime: type, p_size: size } as never);
  if (error || !data) return { ok: false, error: plain(error, "Could not start the upload. Please try again.") };
  const b = data as Begun;
  const admin = createAdminClient();
  const abandon = () => admin.rpc("homework_file_abandon" as never, { p_id: b.id } as never);

  if (b.provider === "r2") {
    const { tenantPrefixForSchool, presignPrivatePut, keySegment } = await import("@/lib/r2");
    const key = [await tenantPrefixForSchool(Number(b.school_id)), ...b.path.map((p) => keySegment(p.key) || "x"),
      `${crypto.randomUUID()}.${EXT[type] ?? "bin"}`].join("/");
    const { error: e2 } = await admin.rpc("homework_file_target" as never, { p_id: b.id, p_ref: key, p_folder: null } as never);
    if (e2) { await abandon(); return { ok: false, error: "Could not start the upload. Please try again." }; }
    return { ok: true, id: b.id, provider: "r2", uploadUrl: await presignPrivatePut(key, 3600) };
  }

  try {
    const { driveStatus, driveStartUpload } = await import("@/lib/gdrive");
    const st = await driveStatus(Number(b.school_id));
    if (!st.connected) { await abandon(); return { ok: false, error: st.broken ?? "Google Drive is not connected yet. Ask the office to connect it in Settings → Files." }; }
    const { uploadUrl, folderId } = await driveStartUpload(Number(b.school_id), b.path.map((p) => p.label), name, type, size, origin);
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
  const row = ((data ?? []) as { provider: "r2" | "gdrive"; ref: string | null; folder_ref: string | null; school_id: number }[])[0];
  if (!row) return { ok: false, error: "This upload has expired. Please try again." };
  const admin = createAdminClient();
  const school = Number(row.school_id);
  const abandon = () => admin.rpc("homework_file_abandon" as never, { p_id: id } as never);

  if (row.provider === "r2") {
    const { headPrivate, deletePrivate } = await import("@/lib/r2");
    if (!row.ref) { await abandon(); return { ok: false, error: "The upload did not start. Please try again." }; }
    const got = await headPrivate(row.ref);
    if (!got) { await abandon(); return { ok: false, error: "The file did not arrive. Please try again." }; }
    const { data: why } = await admin.rpc("homework_file_ready" as never, { p_id: id, p_ref: row.ref, p_real_size: got.size, p_mime: got.contentType } as never);
    if (why) { await deletePrivate(row.ref); await abandon(); return { ok: false, error: String(why) }; }
    return { ok: true };
  }

  const fileId = (driveFileId ?? "").trim();
  const { driveFileMeta, driveDelete } = await import("@/lib/gdrive");
  const meta = fileId ? await driveFileMeta(school, fileId) : null;
  if (!meta || !row.folder_ref || !meta.parents.includes(row.folder_ref)) {
    if (meta) await driveDelete(school, fileId);
    await abandon();
    return { ok: false, error: "The file did not reach the right Google Drive folder. Please try again." };
  }
  const { data: why } = await admin.rpc("homework_file_ready" as never, { p_id: id, p_ref: fileId, p_real_size: meta.size, p_mime: meta.mimeType } as never);
  if (why) { await driveDelete(school, fileId); await abandon(); return { ok: false, error: String(why) }; }
  return { ok: true };
}

/** Delete the stored bytes of files already taken off the database. */
export async function deleteStored(files: { provider: string; ref: string | null; school_id: number }[]): Promise<void> {
  const r2 = files.filter((f) => f.provider === "r2" && f.ref);
  const gd = files.filter((f) => f.provider === "gdrive" && f.ref);
  if (r2.length) { const { deletePrivate } = await import("@/lib/r2"); await Promise.all(r2.map((f) => deletePrivate(f.ref))); }
  if (gd.length) { const { driveDelete } = await import("@/lib/gdrive"); await Promise.all(gd.map((f) => driveDelete(Number(f.school_id), f.ref!))); }
}

export async function removeHomeworkFile(id: number): Promise<Done> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("homework_file_remove" as never, { p_id: id } as never);
  if (error) return { ok: false, error: plain(error, "Could not remove the file.") };
  await deleteStored((data ?? []) as { provider: string; ref: string | null; school_id: number }[]);
  return { ok: true };
}

/** The stored files of a homework, read before it is deleted so their bytes can be removed afterwards. */
export async function storedFilesOf(homeworkId: number): Promise<{ provider: string; ref: string | null; school_id: number }[]> {
  const { data } = await createAdminClient().from("homework_file" as never).select("provider, ref, school_id").eq("homework_id", homeworkId);
  return (data ?? []) as { provider: string; ref: string | null; school_id: number }[];
}

/** Files of many homework at once, grouped by homework (for a student's list). */
export async function listFilesMany(homeworkIds: number[], studentId: number | null): Promise<Map<number, HomeworkFile[]>> {
  const out = new Map<number, HomeworkFile[]>();
  if (!homeworkIds.length) return out;
  const supabase = await createClient();
  const { data } = await supabase.rpc("homework_files_many" as never, { p_ids: homeworkIds, p_student: studentId } as never);
  for (const f of (data ?? []) as (HomeworkFile & { homework_id: number })[]) {
    const hid = Number(f.homework_id);
    out.set(hid, [...(out.get(hid) ?? []), { ...f, id: Number(f.id), student_id: f.student_id == null ? null : Number(f.student_id), size: Number(f.size) }]);
  }
  return out;
}
