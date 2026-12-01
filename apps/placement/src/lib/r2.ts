import "server-only";
import { AwsClient } from "aws4fetch";

// Private storage for student documents, photos and resumes. The bucket has no public address: files are
// written by a short-lived link the browser uses directly and read only through
// a short-lived link made after the app has checked who is asking.
// Settings come from the Worker's environment; nothing is set in code.

const ACCOUNT = process.env.R2_ACCOUNT_ID || "";
const BUCKET = process.env.PLC_R2_BUCKET || "eternity-placement-private";
const ENDPOINT = `https://${ACCOUNT}.r2.cloudflarestorage.com/${BUCKET}`;

export const storageReady = () =>
  !!(ACCOUNT && process.env.PLC_R2_ACCESS_KEY_ID && process.env.PLC_R2_SECRET_ACCESS_KEY);

let _client: AwsClient | null = null;
function client() {
  if (!_client) {
    _client = new AwsClient({
      accessKeyId: process.env.PLC_R2_ACCESS_KEY_ID || "",
      secretAccessKey: process.env.PLC_R2_SECRET_ACCESS_KEY || "",
      service: "s3",
      region: "auto",
    });
  }
  return _client;
}

const EXT: Record<string, string> = {
  "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  };

// A key is only ever used if it matches this whole pattern: letters, digits, dot, dash, underscore
// and slash; no percent signs, queries, fragments or backslashes, no empty, "." or ".." parts.
const SAFE_KEY = /^[A-Za-z0-9][A-Za-z0-9._\-\/]{0,399}$/;
export function isSafeKey(key: unknown): key is string {
  return typeof key === "string" && SAFE_KEY.test(key) && key.split("/").every((p) => p !== "" && p !== "." && p !== "..");
}
export function assertSafeKey(key: unknown): asserts key is string {
  if (!isSafeKey(key)) throw new Error("Unsafe storage key");
}
// The one place a storage address is built. The path must come out exactly as intended.
function objectUrl(key: string): URL {
  assertSafeKey(key);
  const u = new URL(`${ENDPOINT}/${key}`);
  if (u.pathname !== `/${BUCKET}/${key}` || u.search || u.hash) throw new Error("Unsafe storage key");
  return u;
}

// placement/<organisation>/<kind>/<student>/<random>.<ext>: the database accepts only keys of exactly this shape for its rows.
export type FileKind = "cred" | "photo" | "resume";
export const studentFileKey = (kind: FileKind, org: string, student: number, contentType: string) =>
  `placement/${org}/${kind}/${student}/${crypto.randomUUID()}.${EXT[contentType] ?? "bin"}`;
export const keyBelongs = (key: string, kind: FileKind, org: string, student: number) =>
  isSafeKey(key) && key.startsWith(`placement/${org}/${kind}/${student}/`);

// Keys handed to a signed-in person for an upload are sealed: <stem>-<time>-<signature>.<ext>. The
// signature ties the key to that person and the time it was issued, so a later "clean up" can only
// ever remove a file this same person was just given a key for, never somebody else's.
const SEAL_MAX_AGE_MS = 30 * 60 * 1000;
async function sign(message: string): Promise<string> {
  const secret = process.env.PLC_R2_SECRET_ACCESS_KEY || "";
  if (!secret) throw new Error("Storage is not set up");
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`plc-key-seal|${message}`)));
  return Array.from(mac.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}
const SEALED = /^(.+)-([0-9a-z]{6,10})-([0-9a-f]{32})(\.[a-z0-9]{1,8})$/;
export async function sealKey(plainKey: string, userId: string): Promise<string> {
  assertSafeKey(plainKey);
  const m = /^(.+)(\.[a-z0-9]{1,8})$/.exec(plainKey);
  if (!m) throw new Error("Unsafe storage key");
  const ts = Date.now().toString(36);
  const sig = await sign(`${m[1]}${m[2]}|${ts}|${userId}`);
  return `${m[1]}-${ts}-${sig}${m[2]}`;
}
// True only for a key this person was issued within the last half hour.
export async function issuedTo(key: string, userId: string): Promise<boolean> {
  if (!isSafeKey(key)) return false;
  const m = SEALED.exec(key);
  if (!m) return false;
  const age = Date.now() - parseInt(m[2], 36);
  if (!(age >= -60_000 && age <= SEAL_MAX_AGE_MS)) return false;
  try {
    return (await sign(`${m[1]}${m[4]}|${m[2]}|${userId}`)) === m[3];
  } catch {
    return false;
  }
}
// Removes a file after a failed save, but only one this person was just issued a key for. Returns a
// sentence to add to the message when the file could not be removed, otherwise an empty string.
export async function discardIssued(key: string | null | undefined, userId: string): Promise<string> {
  if (!key || !(await issuedTo(key, userId))) return "";
  const r = await deleteObject(key);
  return r.ok ? "" : " The uploaded file could not be cleared; tell your administrator.";
}

// The link is good for one PUT of this content type (the browser sends the same Content-Type) and, when
// PLC_R2_BIND_SIZE=1, of exactly this many bytes. The size is also checked after the upload (headObject).
export async function presignPut(key: string, contentType?: string, size?: number, expiresSec = 300): Promise<string> {
  const u = objectUrl(key);
  u.searchParams.set("X-Amz-Expires", String(expiresSec));
  const headers: Record<string, string> = {};
  if (contentType) headers["Content-Type"] = contentType;
  if (size && process.env.PLC_R2_BIND_SIZE === "1") headers["Content-Length"] = String(Math.trunc(size));
  return (await client().sign(u.toString(), { method: "PUT", headers, aws: { signQuery: true } })).url;
}

export async function presignGetNamed(key: string, filename: string, expiresSec = 120): Promise<string> {
  const u = objectUrl(key);
  u.searchParams.set("X-Amz-Expires", String(expiresSec));
  const safe = filename.replace(/["\\\r\n]/g, "_");
  u.searchParams.set(
    "response-content-disposition",
    `inline; filename="${safe.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
  );
  return (await client().sign(u.toString(), { method: "GET", aws: { signQuery: true } })).url;
}

// What actually landed: its size and type, or null when nothing is there.
export async function headObject(key: string): Promise<{ size: number; contentType: string } | null> {
  try {
    const r = await client().fetch(objectUrl(key).toString(), { method: "HEAD" });
    if (!r.ok) return null;
    return { size: Number(r.headers.get("content-length") ?? 0), contentType: r.headers.get("content-type") ?? "" };
  } catch {
    return null;
  }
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

// Writes a file from the server. The caller has already checked size and type.
export async function putObject(key: string, body: ArrayBuffer, contentType: string): Promise<boolean> {
  try {
    const r = await client().fetch(objectUrl(key).toString(), {
      method: "PUT", body, headers: { "Content-Type": contentType, "X-Amz-Content-Sha256": "UNSIGNED-PAYLOAD" },
    });
    return r.ok;
  } catch {
    return false;
  }
}


// After a browser upload: the key must be one this person was just issued, for this kind, organisation and student, and what
// landed must have an allowed type and size. On any failure the file is removed again (or a sentence says it could not be).
export async function checkUpload(key: string, kind: FileKind, org: string, student: number, userId: string, types: string[], max: number):
  Promise<{ ok: true; size: number; type: string } | { ok: false; error: string }> {
  if (!keyBelongs(key, kind, org, student) || !(await issuedTo(key, userId))) return { ok: false, error: "This upload is not valid. Try again." };
  const head = await headObject(key);
  if (!head || head.size <= 0 || head.size > max || !types.includes(head.contentType.split(";")[0].trim())) {
    return { ok: false, error: "The file is not an allowed type or is too large." + (await discardIssued(key, userId)) };
  }
  return { ok: true, size: head.size, type: head.contentType.split(";")[0].trim() };
}
