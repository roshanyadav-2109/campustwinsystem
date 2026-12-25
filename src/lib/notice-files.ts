// The files a notice can carry (owner, 25 Dec 2026): pictures, PDF, Word, Excel and PowerPoint, up to 10, each up to
// 10 MB. One list for the form, the server check and the display, so they never disagree. Stored in comms.announcement.files (1061).

export type NoticeFileKind = "image" | "pdf" | "word" | "excel" | "powerpoint";
export type NoticeUpload = { url: string; name: string; size: number; kind: NoticeFileKind };

export const NOTICE_MAX_FILES = 10;
export const NOTICE_MAX_BYTES = 10 * 1024 * 1024; // the media store's limit (MEDIA_MAX in lib/r2)
export const NOTICE_NAME_MAX = 200;

const OFFICE = "application/vnd.openxmlformats-officedocument";
const TYPES: Record<string, { kind: NoticeFileKind; mime: string }> = {
  jpg: { kind: "image", mime: "image/jpeg" }, png: { kind: "image", mime: "image/png" },
  webp: { kind: "image", mime: "image/webp" }, gif: { kind: "image", mime: "image/gif" },
  pdf: { kind: "pdf", mime: "application/pdf" },
  doc: { kind: "word", mime: "application/msword" }, docx: { kind: "word", mime: `${OFFICE}.wordprocessingml.document` },
  xls: { kind: "excel", mime: "application/vnd.ms-excel" }, xlsx: { kind: "excel", mime: `${OFFICE}.spreadsheetml.sheet` },
  ppt: { kind: "powerpoint", mime: "application/vnd.ms-powerpoint" }, pptx: { kind: "powerpoint", mime: `${OFFICE}.presentationml.presentation` },
};

export const NOTICE_ACCEPT = [...Object.keys(TYPES), "jpeg"].map((e) => `.${e}`).join(",");

export const extOfMime = (mime: string) => Object.keys(TYPES).find((e) => TYPES[e].mime === mime) ?? null;

/** The type of a file by its name; by what the browser says only when the name has no known ending (some computers give
 *  Office files no type at all, so the name comes first). Null: not a kind a notice can carry. */
export function noticeType(name: string, mime = ""): { ext: string; kind: NoticeFileKind; mime: string } | null {
  const tail = name.toLowerCase().split(/[?#]/)[0].split(".").pop() ?? "";
  const ext = tail === "jpeg" ? "jpg" : Object.hasOwn(TYPES, tail) ? tail : extOfMime(mime);
  return ext ? { ext, ...TYPES[ext] } : null;
}

export const sizeWords = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
