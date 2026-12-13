import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase";
import { filesOrigin, physicalKey, signFileToken, SECRET_NAME, STORE_BINDING, type FileToken } from "@/lib/file-token";

// Private storage for placement files, in our R2 (owner, 13 Dec 2026), reached through this Worker's binding (FILES_PLACEMENT; the
// demo: the eternity-placement-private folder of eternity-sandbox-files). No public address and no S3 keys: the browser uploads
// to a short signed link, and a file opens through a short signed link (src/lib/file-token.ts) made after the app has checked who
// is asking, on media.campustwin.org (or the institution's own address), which opens it only in that same person's session.
const PRODUCT = "placement" as const;
const STORE = "placement" as const;
const LINK_TTL = 300;
type R2Obj = { size: number; httpMetadata?: { contentType?: string } };
type R2Bucket = {
  head(key: string): Promise<R2Obj | null>;
  put(key: string, body: ArrayBuffer, opts?: { httpMetadata?: { contentType?: string } }): Promise<R2Obj | null>;
  delete(key: string): Promise<void>;
};
function bucket(): { b: R2Bucket; shared: boolean } | null {
  try {
    const env = getCloudflareContext().env as unknown as Record<string, unknown>;
    const b = env[STORE_BINDING[STORE]] as R2Bucket | undefined;
    return b ? { b, shared: env.FILES_SHARED === "1" } : null;
  } catch {
    return null;
  }
}
const secret = () => process.env[SECRET_NAME[PRODUCT]] || "";

export const storageReady = () => !!bucket() && secret().length >= 32;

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
function objectKey(key: string): string {
  if (!isSafeKey(key) || key.split("/")[0] !== STORE) throw new Error("Unsafe storage key");
  return key;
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
  const secret = process.env[SECRET_NAME[PRODUCT]] || "";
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

// One upload: the browser PUTs this exact key, with this content type and at most this many bytes, within a few minutes, to
// media.campustwin.org (or the institution's own address). What landed is checked again afterwards (headObject).
export async function presignPut(key: string, contentType?: string, size?: number, expiresSec = 300): Promise<string> {
  return mint("u", objectKey(key), { type: contentType, maxBytes: size ? Math.trunc(size) : 25 * 1024 * 1024, ttl: expiresSec });
}

// Opens a stored file for the signed-in person only (their own session is needed to open it), for about
// five minutes. `user: null` only where the page itself is the credential (a tracking link or an API key, no account).
export async function presignGetNamed(key: string, filename: string, expiresSec = 120, opts: { user?: string | null } = {}): Promise<string> {
  return mint("g", objectKey(key), { name: filename, download: false, ttl: expiresSec, user: opts.user });
}

async function mint(mode: "g" | "u", key: string, o: { name?: string; download?: boolean; type?: string; maxBytes?: number; ttl?: number; user?: string | null }): Promise<string> {
  const org = key.split("/")[1];
  const where = filesOrigin((await headers()).get("host"), process.env.NEXT_PUBLIC_HOST_SUFFIX || "");
  let user = o.user;
  if (mode === "g" && user === undefined) {
    const { data } = await (await createClient()).auth.getClaims();
    user = (data?.claims?.sub as string | undefined) ?? null;
    if (!user) throw new Error("Please sign in again");
  }
  const t: FileToken = {
    v: 1, p: PRODUCT, b: STORE, m: mode, k: key, i: org, s: `${STORE}/${org}/`, e: Math.floor(Date.now() / 1000) + Math.min(o.ttl ?? LINK_TTL, LINK_TTL),
    ...(mode === "g" && user ? { u: user } : {}), ...(where.custom ? { h: where.custom } : {}),
    ...(o.name ? { n: o.name.slice(0, 180) } : {}), ...(o.download ? { d: 1 as const } : {}),
    ...(o.type ? { t: o.type.split(";")[0].trim().toLowerCase() } : {}), ...(o.maxBytes ? { z: Math.trunc(o.maxBytes) } : {}),
  };
  return `${where.origin}/files/${mode}/${await signFileToken(secret(), t)}`;
}

// What actually landed: its size and type, or null when nothing is there.
export async function headObject(key: string): Promise<{ size: number; contentType: string } | null> {
  const st = bucket();
  if (!st) return null;
  try {
    const o = await st.b.head(physicalKey(STORE, objectKey(key), st.shared));
    return o ? { size: o.size, contentType: (o.httpMetadata?.contentType ?? "").split(";")[0].trim().toLowerCase() } : null;
  } catch {
    return null;
  }
}

export async function deleteObject(key: string | null | undefined): Promise<{ ok: boolean; error?: string }> {
  if (!key) return { ok: true };
  const st = bucket();
  try {
    if (!st) throw new Error("Storage is not set up");
    await st.b.delete(physicalKey(STORE, objectKey(key), st.shared));
    return { ok: true };
  } catch (e) {
    const error = e instanceof Error ? e.message : "Delete failed";
    console.error("[r2] could not delete a stored file:", error);
    return { ok: false, error };
  }
}

// Writes a file from the server. The caller has already checked size and type.
export async function putObject(key: string, body: ArrayBuffer, contentType: string): Promise<boolean> {
  const st = bucket();
  if (!st) return false;
  try {
    return !!(await st.b.put(physicalKey(STORE, objectKey(key), st.shared), body, { httpMetadata: { contentType } }));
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
