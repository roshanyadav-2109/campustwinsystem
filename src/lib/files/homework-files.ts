import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Files on homework, kept in CampusTwin storage (the private store in our R2; owner, 13 Dec 2026: no Google Drive or
// OneDrive storage). The browser uploads to a short signed link on the address the person is on (src/core/files-gate.ts);
// these helpers start an upload, check what landed, open and remove files. The database decides who may add, see or
// remove a file (0233).

export type FileKind = "pdf" | "word" | "excel" | "powerpoint" | "text" | "image" | "video" | "audio" | "zip";
export type Provider = "r2";
export type FilePolicy = {
  storage: "campustwin";
  kinds: Record<FileKind, { on: boolean; mb: number }>;
  max_files: number;
  teacher_files: boolean;
  student_files: boolean;
};
export type HomeworkFile = { id: number; student_id: number | null; name: string; mime: string; kind: FileKind; size: number; created_at: string; can_remove: boolean; removed?: string };

type PathPiece = { label: string; key: string };
type Begun = { id: number; provider: Provider; school_id: number; kind: FileKind; path: PathPiece[] };
export type BeginResult = { ok: true; id: number; provider: Provider; uploadUrl: string } | { ok: false; error: string };
export type Done = { ok: true } | { ok: false; error: string };
/** One stored file as the database row holds it (enough to delete its bytes). */
export type StoredFile = { provider: string; ref: string | null; school_id: number };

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
  const rows = (data ?? []) as HomeworkFile[];
  const gone = await supabase.rpc("homework_files_removed" as never, { p_homework: homeworkId, p_student: studentId } as never);
  return [...rows.map((f) => ({ ...f, id: Number(f.id), student_id: f.student_id == null ? null : Number(f.student_id), size: Number(f.size) })),
    ...((gone.data ?? []) as RemovedRow[]).map(removedFile)];
}

// A file the institution deleted: still listed (name, size) so people know it was there.
type RemovedRow = { homework_id?: number; id: number; student_id: number | null; name: string; kind: FileKind; size: number; removed_at: string; reason: string };
const removedFile = (r: RemovedRow): HomeworkFile => ({ id: Number(r.id), student_id: r.student_id == null ? null : Number(r.student_id), name: r.name, mime: "",
  kind: r.kind, size: Number(r.size), created_at: r.removed_at, can_remove: false, removed: r.reason || "Deleted by administrator" });

/** Start one upload. Returns the address the browser PUTs the file's bytes to. */
export async function beginHomeworkUpload(homeworkId: number, studentId: number | null, name: string, mime: string, size: number): Promise<BeginResult> {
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
  const key = [await tenantPrefixForSchool(Number(b.school_id)), ...b.path.map((p) => keySegment(p.key) || "x"), `${crypto.randomUUID()}.${EXT[type] ?? "bin"}`].join("/");
  const { error: e2 } = await admin.rpc("homework_file_target" as never, { p_id: b.id, p_ref: key, p_folder: null } as never);
  if (e2) { await abandon(); return { ok: false, error: "Could not start the upload. Please try again." }; }
  try {
    return { ok: true, id: b.id, provider: "r2", uploadUrl: await presignPrivatePut(key, 3600, { maxBytes: size, type: type || undefined }) };
  } catch {
    await abandon();
    return { ok: false, error: "File storage is not available right now. Please try again later." };
  }
}

/** The browser has sent the bytes: check what landed (size, type) and mark it ready, or remove it. */
export async function confirmHomeworkUpload(id: number): Promise<Done> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("homework_file_pending" as never, { p_id: id } as never);
  const row = ((data ?? []) as { provider: Provider; ref: string | null; school_id: number }[])[0];
  if (!row) return { ok: false, error: "This upload has expired. Please try again." };
  const admin = createAdminClient();
  const abandon = () => admin.rpc("homework_file_abandon" as never, { p_id: id } as never);
  const { headPrivate, deletePrivate } = await import("@/lib/r2");
  if (row.provider !== "r2" || !row.ref) { await abandon(); return { ok: false, error: "The upload did not start. Please try again." }; }
  const got = await headPrivate(row.ref);
  if (!got) { await abandon(); return { ok: false, error: "The file did not arrive. Please try again." }; }
  const { data: why } = await admin.rpc("homework_file_ready" as never, { p_id: id, p_ref: row.ref, p_real_size: got.size, p_mime: got.contentType } as never);
  if (why) { await deletePrivate(row.ref); await abandon(); return { ok: false, error: String(why) }; }
  if (got.etag) await admin.schema("acad" as never).from("homework_file" as never).update({ checksum: got.etag } as never).eq("id", id);
  return { ok: true };
}

/** Delete one file's stored bytes. Never throws. */
export async function deleteHomeworkFileObject(row: StoredFile): Promise<void> {
  try {
    if (row.provider === "r2" && row.ref) { const { deletePrivate } = await import("@/lib/r2"); await deletePrivate(row.ref); }
  } catch { /* best effort */ }
}

/** Delete the stored bytes of files already taken off the database. */
export async function deleteStored(files: StoredFile[]): Promise<void> {
  await Promise.all(files.map(deleteHomeworkFileObject));
}

const STORED_COLUMNS = "provider, ref, school_id";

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
  const gone = await supabase.rpc("homework_files_removed_many" as never, { p_ids: homeworkIds, p_student: studentId } as never);
  for (const f of rows) {
    const hid = Number(f.homework_id);
    out.set(hid, [...(out.get(hid) ?? []), { ...f, id: Number(f.id), student_id: f.student_id == null ? null : Number(f.student_id), size: Number(f.size) }]);
  }
  for (const r of (gone.data ?? []) as RemovedRow[]) {
    const hid = Number(r.homework_id);
    out.set(hid, [...(out.get(hid) ?? []), removedFile(r)]);
  }
  return out;
}

// ---- opening a file ----

/** Open one file for the signed-in person (the database checks they may): a short link, only for them, checked again on open. */
export async function openHomeworkFile(id: number, download: boolean): Promise<Response> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("homework_file_get" as never, { p_id: id } as never);
  const f = ((data ?? []) as { provider: Provider; ref: string | null; school_id: number; name: string; mime: string }[])[0];
  if (!f?.ref || f.provider !== "r2") return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  const { presignGetNamed } = await import("@/lib/r2");
  return new Response(null, { status: 302, headers: {
    Location: await presignGetNamed(f.ref, f.name, download, undefined, { check: { f: "homework_file_get", a: { p_id: id } } }),
    "Cache-Control": "private, no-store",
  } });
}

/** The bytes of one file for the in-app Office preview: the same permission check as opening it, read here, never linked. */
export async function homeworkFileBytes(id: number): Promise<{ body: ReadableStream; size: number } | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("homework_file_get" as never, { p_id: id } as never);
  const f = ((data ?? []) as { provider: Provider; ref: string | null }[])[0];
  if (!f?.ref || f.provider !== "r2") return null;
  const { fileStore } = await import("@/lib/files/store");
  return (await (await fileStore("private"))?.get(f.ref)) ?? null;
}
