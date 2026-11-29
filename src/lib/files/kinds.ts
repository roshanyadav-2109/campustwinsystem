// File kinds as the institution's file settings name them (mirrors app.file_kind in 0233).
// Safe in the browser and on the server.

export const KINDS = ["pdf", "word", "excel", "powerpoint", "text", "image", "video", "audio", "zip"] as const;
export type Kind = (typeof KINDS)[number];

export const KIND_LABEL: Record<Kind, string> = {
  pdf: "PDF", word: "Word documents", excel: "Excel sheets", powerpoint: "PowerPoint slides", text: "Text files",
  image: "Photos", video: "Videos", audio: "Audio recordings", zip: "Zip folders",
};
export const KIND_SHORT: Record<Kind, string> = {
  pdf: "PDF", word: "Word", excel: "Excel", powerpoint: "PowerPoint", text: "text", image: "photos", video: "video", audio: "audio", zip: "zip",
};

const BY_MIME: Record<string, Kind> = {
  "application/pdf": "pdf",
  "application/msword": "word", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "word",
  "application/vnd.oasis.opendocument.text": "word", "application/rtf": "word",
  "application/vnd.ms-excel": "excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "excel",
  "application/vnd.oasis.opendocument.spreadsheet": "excel", "text/csv": "excel",
  "application/vnd.ms-powerpoint": "powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation": "powerpoint",
  "application/vnd.oasis.opendocument.presentation": "powerpoint",
  "text/plain": "text",
  "image/jpeg": "image", "image/png": "image", "image/webp": "image", "image/heic": "image", "image/heif": "image", "image/gif": "image",
  "video/mp4": "video", "video/quicktime": "video", "video/webm": "video", "video/x-matroska": "video", "video/3gpp": "video", "video/x-msvideo": "video",
  "audio/mpeg": "audio", "audio/mp4": "audio", "audio/x-m4a": "audio", "audio/wav": "audio", "audio/x-wav": "audio", "audio/ogg": "audio",
  "audio/webm": "audio", "audio/aac": "audio",
  "application/zip": "zip", "application/x-zip-compressed": "zip", "application/x-7z-compressed": "zip", "application/vnd.rar": "zip",
  "application/x-rar-compressed": "zip",
};

// When the browser does not know a file's type (common for .heic, .mkv, .7z on some systems).
const BY_EXT: Record<string, string> = {
  pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  odt: "application/vnd.oasis.opendocument.text", rtf: "application/rtf", xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ods: "application/vnd.oasis.opendocument.spreadsheet", csv: "text/csv",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odp: "application/vnd.oasis.opendocument.presentation", txt: "text/plain", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
  webp: "image/webp", heic: "image/heic", heif: "image/heif", gif: "image/gif", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm",
  mkv: "video/x-matroska", "3gp": "video/3gpp", avi: "video/x-msvideo", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg",
  aac: "audio/aac", zip: "application/zip", "7z": "application/x-7z-compressed", rar: "application/vnd.rar",
};

/** The content type to send: the browser's own, else one from the file's extension. */
export function mimeOf(file: { name: string; type: string }): string {
  const t = (file.type || "").split(";")[0].trim().toLowerCase();
  if (t && BY_MIME[t]) return t;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return BY_EXT[ext] ?? t ?? "";
}
export function kindOf(mime: string): Kind | null {
  return BY_MIME[(mime || "").split(";")[0].trim().toLowerCase()] ?? null;
}

/** The accept list for a file picker, from the kinds switched on. */
export function acceptFor(on: Kind[]): string {
  const exts = Object.entries(BY_EXT).filter(([, m]) => { const k = BY_MIME[m]; return k && on.includes(k); }).map(([e]) => `.${e}`);
  const mimes = Object.keys(BY_MIME).filter((m) => on.includes(BY_MIME[m]));
  return [...exts, ...mimes].join(",");
}

export function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0)} MB`;
  return `${(bytes / 1073741824).toFixed(1)} GB`;
}
