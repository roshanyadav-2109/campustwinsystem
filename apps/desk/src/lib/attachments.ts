import "server-only";
import { attachmentKey, deleteObject, headObject, issuedTo, keyBelongsToOrg, MAX_BYTES, MAX_MEDIA_BYTES, MEDIA_TYPES, MIME_EXT, presignPut, sealKey, storageReady } from "@/lib/r2";

export type FileIn = { key: string; name?: string };
export type FileOut = { key: string; name: string; size: number; mime: string };
export type UploadAnswer = { key: string; url: string; contentType: string } | { error: string };

const clean = (s: string) => s.replace(/[\r\n\/"]/g, "_").trim().slice(0, 200) || "file";

// An upload link for one file: checked type and size, a sealed key, a five-minute PUT address.
export async function makeUpload(o: { org: string; subject: string; scope: string; name: string; size: number; type: string; allowMedia: boolean }): Promise<UploadAnswer> {
  if (!storageReady()) return { error: "File uploads are not switched on yet." };
  const type = o.type.toLowerCase();
  if (!MIME_EXT[type]) return { error: "Only PDF, JPG, PNG, WEBP, Word (DOCX), MP3 and MP4 files can be attached." };
  if (MEDIA_TYPES.includes(type) && !o.allowMedia) return { error: "This kind of request does not take audio or video files." };
  const max = o.allowMedia ? MAX_MEDIA_BYTES : MAX_BYTES;
  if (!Number.isFinite(o.size) || o.size < 1) return { error: "That file is empty." };
  if (o.size > max) return { error: `That file is too large (${Math.round(max / 1048576)} MB at most).` };
  const key = await sealKey(attachmentKey(o.org, o.scope, type), o.subject);
  return { key, url: await presignPut(key, type), contentType: type };
}

// Files a person says they uploaded: each key must be one we issued to them lately, belong to the organisation, and really
// be in the store with an allowed type and size. Anything that fails is removed. Returns what the database should record.
export async function verifyFiles(files: unknown, o: { org: string; subject: string; allowMedia: boolean }): Promise<{ ok: FileOut[]; error?: string }> {
  if (!Array.isArray(files) || files.length === 0) return { ok: [] };
  if (files.length > 5) return { ok: [], error: "At most 5 files at a time." };
  const out: FileOut[] = [];
  let error: string | undefined;
  for (const f of files as FileIn[]) {
    const key = f?.key;
    if (typeof key !== "string" || !keyBelongsToOrg(key, o.org) || !(await issuedTo(key, o.subject))) { error = "A file could not be attached; please add it again."; continue; }
    const h = await headObject(key);
    const max = o.allowMedia ? MAX_MEDIA_BYTES : MAX_BYTES;
    if (!h || h.size < 1 || h.size > max || !MIME_EXT[h.contentType] || (MEDIA_TYPES.includes(h.contentType) && !o.allowMedia)) {
      error = "A file was missing, empty, too large or of a type that is not accepted."; await deleteObject(key); continue;
    }
    out.push({ key, name: clean(f.name ?? "file"), size: h.size, mime: h.contentType });
  }
  if (error) { for (const f of out) await deleteObject(f.key); return { ok: [], error }; }
  return { ok: out };
}

export const fmtSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);

// Stored-file clean-up, run for a desk admin on a page load (at most every 5 minutes per organisation per server process).
const lastSweep = new Map<string, number>();
export async function sweepSoon(client: { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown }> }, org: string): Promise<void> {
  const now = Date.now();
  if ((lastSweep.get(org) ?? 0) > now - 5 * 60_000 || !storageReady()) return;
  lastSweep.set(org, now);
  if (lastSweep.size > 500) lastSweep.clear();
  try {
    const { data } = await client.rpc("pending_purge", { p_org: org, p_limit: 25 });
    const keys = (data as string[] | null) ?? [];
    if (!keys.length) return;
    const done: string[] = [], failed: string[] = []; let error: string | null = null;
    for (const k of keys) { const r = await deleteObject(k); if (r.ok) done.push(k); else { failed.push(k); error = r.error ?? error; } }
    await client.rpc("ack_purge", { p_org: org, p_done: done, p_failed: failed, p_error: error });
  } catch { /* never block a page */ }
}
