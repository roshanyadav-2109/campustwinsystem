import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { headers } from "next/headers";
import { filesOrigin, physicalKey, signFileToken, SECRET_NAME, STORE_BINDING, type FileToken } from "@/lib/file-token";

// Private storage for admission documents, in our R2 (owner, 13 Dec 2026), reached through this Worker's binding (FILES_ADMISSIONS).
// No public address and no S3 keys: the browser uploads to a short signed link, and a file opens through a short signed link
// (src/lib/file-token.ts) made after the app has checked who is asking.
const PRODUCT = "admissions" as const;
const STORE = "admissions" as const;
const LINK_TTL = 300;
export const MAX_BYTES = 10 * 1024 * 1024;
export const DOC_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
type R2Obj = { size: number; httpMetadata?: { contentType?: string } };
type R2Bucket = { head(key: string): Promise<R2Obj | null>; delete(key: string): Promise<void> };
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
export const NO_STORAGE = "File storage is not set up yet.";

const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const SAFE_KEY = /^[A-Za-z0-9][A-Za-z0-9._\-\/]{0,399}$/;
export function isSafeKey(key: unknown): key is string {
  return typeof key === "string" && SAFE_KEY.test(key) && key.split("/").every((p) => p !== "" && p !== "." && p !== "..");
}
function objectKey(key: string): string {
  if (!isSafeKey(key) || key.split("/")[0] !== STORE) throw new Error("Unsafe storage key");
  return key;
}

// admissions/<organisation>/app/<application>/<random>.<ext>: the database accepts only keys of exactly this shape for the application.
export const docKey = (org: string, application: number, contentType: string) =>
  `admissions/${org}/app/${application}/${crypto.randomUUID()}.${EXT[contentType] ?? "bin"}`;
export const keyBelongs = (key: string, org: string, application: number) => isSafeKey(key) && key.startsWith(`admissions/${org}/app/${application}/`);

async function mint(mode: "g" | "u", key: string, o: { name?: string; type?: string; maxBytes?: number; ttl?: number; user?: string | null; check?: FileToken["c"] }): Promise<string> {
  const org = key.split("/")[1];
  const where = filesOrigin((await headers()).get("host"), process.env.NEXT_PUBLIC_HOST_SUFFIX || "");
  const t: FileToken = {
    v: 1, p: PRODUCT, b: STORE, m: mode, k: key, i: org, s: `${STORE}/${org}/`, e: Math.floor(Date.now() / 1000) + Math.min(o.ttl ?? LINK_TTL, LINK_TTL),
    ...(mode === "g" && o.user ? { u: o.user } : {}), ...(where.custom ? { h: where.custom } : {}),
    ...(o.name ? { n: o.name.slice(0, 180) } : {}),
    ...(o.type ? { t: o.type.split(";")[0].trim().toLowerCase() } : {}), ...(o.maxBytes ? { z: Math.trunc(o.maxBytes) } : {}),
    ...(o.check ? { c: o.check } : {}),
  };
  return `${where.origin}/files/${mode}/${await signFileToken(secret(), t)}`;
}

// One upload: the browser PUTs this exact key, with this content type and at most this many bytes, within a few minutes.
export async function presignPut(key: string, contentType: string, size: number, expiresSec = 300): Promise<string> {
  return mint("u", objectKey(key), { type: contentType, maxBytes: size, ttl: expiresSec });
}

// Opens a stored file. `user`: the office person's auth id (their own session is needed to open it), or null for an applicant link
// (the app has already checked their portal session; the link lives about two minutes).
export async function presignGetNamed(key: string, filename: string, expiresSec: number, opts: { user: string | null; check?: FileToken["c"] }): Promise<string> {
  return mint("g", objectKey(key), { name: filename, ttl: expiresSec, user: opts.user, check: opts.check });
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
