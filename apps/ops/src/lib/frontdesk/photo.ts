import "server-only";

// Visitor photos taken by the guard at sign-in (0868). Kept in the private file store (the VISITOR_PHOTOS binding, owner's choice:
// the existing private bucket, its own visitor-photos/ folder), never on a public address: the app hands a photo out only after
// public.ops_visitor_photo_key says the person may see that desk. The store deletes them after 90 days (lifecycle rule).

type Obj = { body: ReadableStream; httpMetadata?: { contentType?: string } };
type Bucket = {
  put(key: string, value: ArrayBuffer | Uint8Array, opts?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<Obj | null>;
  delete(key: string): Promise<void>;
};

export const PHOTO_MAX_BYTES = 400 * 1024;

async function bucket(): Promise<Bucket | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    return (getCloudflareContext().env as { VISITOR_PHOTOS?: Bucket }).VISITOR_PHOTOS ?? null;
  } catch {
    return null; // local dev, or no Cloudflare context
  }
}

export async function photoStoreReady(): Promise<boolean> {
  return !!(await bucket());
}

// The camera sends a JPEG as a data URL. Only a real JPEG within the size limit is accepted.
export function decodeJpeg(dataUrl: string): Uint8Array | null {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m || m[1].length > Math.ceil(PHOTO_MAX_BYTES / 3) * 4 + 4) return null;
  let bin: string;
  try { bin = atob(m[1]); } catch { return null; }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  if (out.length < 200 || out.length > PHOTO_MAX_BYTES || out[0] !== 0xff || out[1] !== 0xd8 || out[2] !== 0xff) return null;
  return out;
}

export const photoKey = (school: number, unit: number) => `visitor-photos/${school}/${unit}/${crypto.randomUUID()}.jpg`;
const SAFE = /^visitor-photos\/\d+\/\d+\/[0-9a-f-]{36}\.jpg$/;

export async function putPhoto(key: string, bytes: Uint8Array): Promise<boolean> {
  const b = await bucket();
  if (!b || !SAFE.test(key)) return false;
  try { await b.put(key, bytes, { httpMetadata: { contentType: "image/jpeg" } }); return true; } catch (e) {
    console.error("[visitor-photo] could not store:", e instanceof Error ? e.message : e);
    return false;
  }
}

export async function getPhoto(key: string): Promise<Obj | null> {
  const b = await bucket();
  if (!b || !SAFE.test(key)) return null;
  try { return await b.get(key); } catch { return null; }
}

export async function dropPhoto(key: string): Promise<void> {
  const b = await bucket();
  if (!b || !SAFE.test(key)) return;
  try { await b.delete(key); } catch { /* the 90-day rule removes it anyway */ }
}
