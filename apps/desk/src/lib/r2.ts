import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase";
import { filesOrigin, physicalKey, signFileToken, SECRET_NAME, STORE_BINDING, type FileToken } from "@/lib/file-token";

// Private storage for request attachments, in our R2 (owner, 13 Dec 2026), reached through this Worker's binding (FILES_DESK; the
// demo: the eternity-desk-private folder of eternity-sandbox-files). No public address and no S3 keys: the browser uploads
// to a short signed link, and a file opens through a short signed link (src/lib/file-token.ts) made after the app has checked who
// is asking, on media.campustwin.org (or the institution's own address), which opens it only in that same person's session.
const PRODUCT = "desk" as const;
const STORE = "desk" as const;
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
function objectKey(key: string): string {
  if (!isSafeKey(key) || key.split("/")[0] !== STORE) throw new Error("Unsafe storage key");
  return key;
}

// desk/<organisation>/<scope>/<random>.<ext>
export const attachmentKey = (org: string, scope: string, contentType: string) => `desk/${org}/${scope}/${crypto.randomUUID()}.${MIME_EXT[contentType] ?? "bin"}`;
export const keyBelongsToOrg = (key: string, org: string) => isSafeKey(key) && key.startsWith(`desk/${org}/`);

// Keys handed out for an upload are sealed: <stem>-<time>-<signature>.<ext>. The signature ties the key to who it was issued to
// (a staff login, a portal page, a tracking link or an API key) and the moment, so a later clean-up only ever removes a file
// that same party was just given a key for, and only keys we issued can be attached to a request.
const SEAL_MAX_AGE_MS = 30 * 60 * 1000;
async function sign(message: string): Promise<string> {
  const secret = process.env[SECRET_NAME[PRODUCT]] || "";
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

// One upload: the browser PUTs this exact key, with this content type and at most this many bytes, within a few minutes, to
// media.campustwin.org (or the institution's own address). What landed is checked again afterwards (headObject).
export async function presignPut(key: string, contentType: string, expiresSec = 300): Promise<string> {
  return mint("u", objectKey(key), { type: contentType, maxBytes: MAX_MEDIA_BYTES, ttl: expiresSec });
}

// Opens a stored file (always as a download, never rendered) for the signed-in person only (their own session is needed to open it), for about
// five minutes. `user: null` only where the page itself is the credential (a tracking link or an API key, no account).
export async function presignGetNamed(key: string, filename: string, expiresSec = 120, opts: { user?: string | null } = {}): Promise<string> {
  return mint("g", objectKey(key), { name: filename, download: true, ttl: expiresSec, user: opts.user });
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
