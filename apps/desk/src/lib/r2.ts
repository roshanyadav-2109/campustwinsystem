import "server-only";
import { AwsClient } from "aws4fetch";

// Private storage for request attachments. The bucket has no public address: files are written with a short-lived link
// the browser uses directly, and read only through a short-lived link made after the app has checked who is asking.
// Settings come from the Worker's environment (R2_ACCOUNT_ID, DESK_R2_BUCKET, DESK_R2_ACCESS_KEY_ID, DESK_R2_SECRET_ACCESS_KEY).

const ACCOUNT = process.env.R2_ACCOUNT_ID || "";
const BUCKET = process.env.DESK_R2_BUCKET || "eternity-desk-private";
const ENDPOINT = `https://${ACCOUNT}.r2.cloudflarestorage.com/${BUCKET}`;

export const storageReady = () => !!(ACCOUNT && process.env.DESK_R2_ACCESS_KEY_ID && process.env.DESK_R2_SECRET_ACCESS_KEY);

let _client: AwsClient | null = null;
function client() {
  if (!_client) {
    _client = new AwsClient({ accessKeyId: process.env.DESK_R2_ACCESS_KEY_ID || "", secretAccessKey: process.env.DESK_R2_SECRET_ACCESS_KEY || "", service: "s3", region: "auto" });
  }
  return _client;
}

export const MIME_EXT: Record<string, string> = {
  "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx", "audio/mpeg": "mp3", "video/mp4": "mp4",
};
export const MEDIA_TYPES = ["audio/mpeg", "video/mp4"];
export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

// A key is only ever used if it matches this whole pattern (no percent signs, queries, backslashes, empty, "." or ".." parts).
const SAFE_KEY = /^[A-Za-z0-9][A-Za-z0-9._\-\/]{0,399}$/;
export function isSafeKey(key: unknown): key is string {
  return typeof key === "string" && SAFE_KEY.test(key) && key.split("/").every((p) => p !== "" && p !== "." && p !== "..");
}
function objectUrl(key: string): URL {
  if (!isSafeKey(key)) throw new Error("Unsafe storage key");
  const u = new URL(`${ENDPOINT}/${key}`);
  if (u.pathname !== `/${BUCKET}/${key}` || u.search || u.hash) throw new Error("Unsafe storage key");
  return u;
}

// desk/<organisation>/<scope>/<random>.<ext>
export const attachmentKey = (org: string, scope: string, contentType: string) => `desk/${org}/${scope}/${crypto.randomUUID()}.${MIME_EXT[contentType] ?? "bin"}`;
export const keyBelongsToOrg = (key: string, org: string) => isSafeKey(key) && key.startsWith(`desk/${org}/`);

// Keys handed out for an upload are sealed: <stem>-<time>-<signature>.<ext>. The signature ties the key to who it was issued to
// (a staff login, a portal page, a tracking link or an API key) and the moment, so a later clean-up only ever removes a file
// that same party was just given a key for, and only keys we issued can be attached to a request.
const SEAL_MAX_AGE_MS = 30 * 60 * 1000;
async function sign(message: string): Promise<string> {
  const secret = process.env.DESK_R2_SECRET_ACCESS_KEY || "";
  if (!secret) throw new Error("Storage is not set up");
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`desk-key-seal|${message}`)));
  return Array.from(mac.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}
const SEALED = /^(.+)-([0-9a-z]{6,10})-([0-9a-f]{32})(\.[a-z0-9]{1,8})$/;
export async function sealKey(plainKey: string, subject: string): Promise<string> {
  if (!isSafeKey(plainKey)) throw new Error("Unsafe storage key");
  const m = /^(.+)(\.[a-z0-9]{1,8})$/.exec(plainKey);
  if (!m) throw new Error("Unsafe storage key");
  const ts = Date.now().toString(36);
  return `${m[1]}-${ts}-${await sign(`${m[1]}${m[2]}|${ts}|${subject}`)}${m[2]}`;
}
export async function issuedTo(key: string, subject: string): Promise<boolean> {
  if (!isSafeKey(key)) return false;
  const m = SEALED.exec(key);
  if (!m) return false;
  const age = Date.now() - parseInt(m[2], 36);
  if (!(age >= -60_000 && age <= SEAL_MAX_AGE_MS)) return false;
  try { return (await sign(`${m[1]}${m[4]}|${m[2]}|${subject}`)) === m[3]; } catch { return false; }
}

export async function presignPut(key: string, contentType: string, expiresSec = 300): Promise<string> {
  const u = objectUrl(key);
  u.searchParams.set("X-Amz-Expires", String(expiresSec));
  return (await client().sign(u.toString(), { method: "PUT", headers: { "Content-Type": contentType }, aws: { signQuery: true } })).url;
}

export async function presignGetNamed(key: string, filename: string, expiresSec = 120): Promise<string> {
  const u = objectUrl(key);
  u.searchParams.set("X-Amz-Expires", String(expiresSec));
  const safe = filename.replace(/["\\r\n]/g, "_");
  // always a download, never rendered in our origin
  u.searchParams.set("response-content-disposition", `attachment; filename="${safe.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
  return (await client().sign(u.toString(), { method: "GET", aws: { signQuery: true } })).url;
}

export async function headObject(key: string): Promise<{ size: number; contentType: string } | null> {
  try {
    const r = await client().fetch(objectUrl(key).toString(), { method: "HEAD" });
    if (!r.ok) return null;
    return { size: Number(r.headers.get("content-length") ?? 0), contentType: (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase() };
  } catch { return null; }
}

export async function deleteObject(key: string | null | undefined): Promise<{ ok: boolean; error?: string }> {
  if (!key) return { ok: true };
  try {
    const r = await client().fetch(objectUrl(key).toString(), { method: "DELETE" });
    if (!r.ok && r.status !== 404) throw new Error(`Storage answered ${r.status}`);
    return { ok: true };
  } catch (e) {
    const error = e instanceof Error ? e.message : "Delete failed";
    console.error("[r2] could not delete a stored file:", error);
    return { ok: false, error };
  }
}
