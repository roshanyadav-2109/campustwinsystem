// Signed file links (owner, 13 Dec 2026: every institution file lives in our R2, served on the address the person is on).
//
// Plain WebCrypto, no Next.js: the CampusTwin Worker entry (cf-worker.ts), the CampusTwin app and every product share it.
// Each product keeps a VERBATIM copy at apps/<product>/src/lib/file-token.ts (their builds cannot import from here): change all.
//
// Where a file is opened or uploaded:
//   - an institution on our own addresses (<slug>.campustwin.org, desk.campustwin.org ...): https://media.campustwin.org/files/...
//     (the demo: media-sbx.campustwin.org);
//   - an institution on its own address (erp.college.edu, CampusTwin and Placement, migration 0901): that address, /files/...
//
// A link is a token: base64url(JSON) "." base64url(HMAC-SHA256). It names the product that made it (p, whose secret signs it),
// the store (b), the exact object key (k), the institution (i) and the institution's key prefix (s), the expiry (e, ~5 minutes),
// the person it was made for (u: private files open only in that person's own signed-in session), and for a custom address the
// host (h). The server makes one only after its normal permission check. The opener checks the signature (constant time), the
// expiry, that the key sits under the institution's prefix, that the prefix really is that institution's, and the host.

export type Product = "campustwin" | "desk" | "hr" | "ops" | "alumni" | "placement" | "admissions";
export type Store = "media" | "private" | "desk" | "hr" | "ops" | "alumni" | "placement" | "admissions";

export type FileToken = {
  v: 1;
  /** made by */ p: Product;
  /** store */ b: Store;
  /** open (g) or upload (u) */ m: "g" | "u";
  /** object key */ k: string;
  /** institution: a CampusTwin slug, or an organisation id / school id in the office products */ i: string;
  /** that institution's key prefix, ending in "/" */ s: string;
  /** expiry, unix seconds */ e: number;
  /** the person (auth user id) the link was made for; absent only for links that are themselves the credential (tracking pages) */ u?: string;
  /** a custom address the link is for; absent = the media address */ h?: string;
  /** file name to show */ n?: string;
  /** always download */ d?: 1;
  /** content type (open: what to send; upload: what must be sent) */ t?: string;
  /** upload: most bytes allowed */ z?: number;
  /** open: a check run again with the person's own session before the file is sent (database function, schema, arguments) */
  c?: { f: string; sc?: string; a: Record<string, unknown> };
};

/** The live bucket each store is, also the folder it gets inside the one demo bucket (eternity-sandbox-files). */
export const STORE_BUCKET: Record<Store, string> = {
  media: "campustwin-media", private: "campustwin-private", desk: "eternity-desk-private", hr: "eternity-hr-private",
  ops: "eternity-ops-private", alumni: "eternity-alumni-private", placement: "eternity-placement-private",
  admissions: "eternity-admissions-private",
};
/** The Worker binding each store is reached through (wrangler.jsonc r2_buckets). */
export const STORE_BINDING: Record<Store, string> = {
  media: "FILES_MEDIA", private: "FILES_PRIVATE", desk: "FILES_DESK", hr: "FILES_HR", ops: "FILES_OPS", alumni: "FILES_ALUMNI", placement: "FILES_PLACEMENT",
  admissions: "FILES_ADMISSIONS",
};
/** Which product may make links to which store, and how. */
export const MAY: Record<Product, Partial<Record<Store, ("g" | "u")[]>>> = {
  campustwin: { media: ["g", "u"], private: ["g", "u"], desk: ["g"], ops: ["u"] },
  desk: { desk: ["g", "u"] },
  hr: { hr: ["g", "u"] },
  ops: { ops: ["g", "u"], desk: ["g"] },
  alumni: { alumni: ["g", "u"] },
  placement: { placement: ["g", "u"] },
  admissions: { admissions: ["g", "u"] },
};
/** The secret's name in each Worker: a product signs with its own; CampusTwin's Worker (which serves every file) holds them all. */
export const SECRET_NAME: Record<Product, string> = {
  campustwin: "FILES_SECRET_CAMPUSTWIN", desk: "FILES_SECRET_DESK", hr: "FILES_SECRET_HR", ops: "FILES_SECRET_OPS",
  alumni: "FILES_SECRET_ALUMNI", placement: "FILES_SECRET_PLACEMENT",
  admissions: "FILES_SECRET_ADMISSIONS",
};

/** In the demo every store is a folder of one bucket (FILES_SHARED=1); on live each store is its own bucket. */
export function physicalKey(store: Store, key: string, shared: boolean): string {
  return shared ? `${STORE_BUCKET[store]}/${key}` : key;
}

const SEG = "[a-z0-9][a-z0-9._-]{0,79}";
const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._\-\/]{0,399}$/;
/** No empty, "." or ".." parts, no percent signs, queries or backslashes. */
export function safeKey(key: unknown): key is string {
  return typeof key === "string" && KEY_RE.test(key) && key.split("/").every((p) => p !== "" && p !== "." && p !== "..");
}

/** Is `prefix` exactly the key prefix of institution `inst` in this store? (No database: the prefix spells the institution.) */
export function prefixOf(store: Store, inst: string, prefix: string): boolean {
  if (!inst || !prefix.endsWith("/")) return false;
  switch (store) {
    case "media": case "private": {
      // schools/<slug>/, universities/<slug>/, or a campus: universities/<uni>/campuses/<slug>/
      if (!new RegExp(`^${SEG}$`).test(inst)) return false;
      return prefix === `schools/${inst}/` || prefix === `universities/${inst}/`
        || new RegExp(`^universities/${SEG}/campuses/${inst.replace(/\./g, "\\.")}/$`).test(prefix);
    }
    case "ops": return /^[0-9]{1,12}$/.test(inst) && prefix === `ops/${inst}/`;
    default: return /^[A-Za-z0-9-]{1,64}$/.test(inst) && prefix === `${store}/${inst}/`;
  }
}

/** Every rule a token must meet apart from its signature and the host. */
export function tokenSound(t: FileToken, now = Date.now()): boolean {
  return t.v === 1 && typeof t.e === "number" && t.e * 1000 > now && t.e * 1000 < now + 2 * 3600_000
    && !!MAY[t.p]?.[t.b]?.includes(t.m) && safeKey(t.k) && t.k.startsWith(t.s) && t.k.length > t.s.length && prefixOf(t.b, t.i, t.s);
}

// ------------------------------------------------------------------ signing
const enc = new TextEncoder();
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const keys = new Map<string, Promise<CryptoKey>>();
function hmacKey(secret: string): Promise<CryptoKey> {
  let k = keys.get(secret);
  if (!k) { k = crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]); keys.set(secret, k); }
  return k;
}

export async function signFileToken(secret: string, t: FileToken): Promise<string> {
  if (!secret || secret.length < 32) throw new Error("File links are not set up");
  if (!tokenSound(t)) throw new Error("Refused file link");
  const body = b64u(enc.encode(JSON.stringify(t)));
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(`ctf1.${body}`)));
  return `${body}.${b64u(mac)}`;
}

/** The token's claims when the signature (checked in constant time by WebCrypto) and every rule hold; else null. */
export async function verifyFileToken(secretFor: (p: Product) => string | undefined, token: string): Promise<FileToken | null> {
  try {
    if (token.length > 4000) return null;
    const dot = token.indexOf(".");
    if (dot < 1) return null;
    const body = token.slice(0, dot), mac = token.slice(dot + 1);
    const t = JSON.parse(new TextDecoder().decode(unb64u(body))) as FileToken;
    const secret = t && typeof t.p === "string" && Object.prototype.hasOwnProperty.call(SECRET_NAME, t.p) ? secretFor(t.p) : undefined;
    if (!secret || secret.length < 32) return null;
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret), unb64u(mac) as BufferSource, enc.encode(`ctf1.${body}`));
    return ok && tokenSound(t) ? t : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ addresses
export const FILES_BASE_DOMAIN = "campustwin.org";
/** Our own addresses: the base domain and anything under it (and local ones). */
export function ourHost(host: string): boolean {
  const h = host.split(":")[0].toLowerCase().replace(/\.$/, "");
  return !h || h === FILES_BASE_DOMAIN || h.endsWith("." + FILES_BASE_DOMAIN) || h === "localhost" || /^[0-9.]+$/.test(h) || h.endsWith(".workers.dev");
}
/** media.campustwin.org, or media-sbx.campustwin.org in the demo (suffix "-sbx"). */
export const mediaHost = (suffix: string) => `media${suffix}.${FILES_BASE_DOMAIN}`;
/** Where links are made for a request that came in on `host`: the institution's own address, else the media address. */
export function filesOrigin(host: string | null | undefined, suffix: string): { origin: string; custom: string | null } {
  const h = (host ?? "").split(":")[0].toLowerCase().replace(/\.$/, "");
  if (h && !ourHost(h)) return { origin: `https://${h}`, custom: h };
  return { origin: `https://${mediaHost(suffix)}`, custom: null };
}

// ------------------------------------------------------------------ what a file is sent as
const INLINE = /^(image\/(png|jpeg|gif|webp|avif|heic|heif)|application\/pdf|video\/[a-z0-9.+-]+|audio\/[a-z0-9.+-]+)$/;
/** Shown in the browser only for photos, PDFs, video and audio; everything else (and anything asked as a download) downloads. */
export function dispositionFor(name: string, type: string, download: boolean): string {
  const clean = (name || "file").replace(/[\r\n"\\\/]/g, "_").slice(0, 180);
  const ascii = clean.replace(/[^\x20-\x7e]/g, "_");
  return `${download || !INLINE.test(type) ? "attachment" : "inline"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(clean)}`;
}
/** A safe content type to send: the stored one when it looks like one, else a download. */
export function sendType(t: string | null | undefined): string {
  const v = (t ?? "").split(";")[0].trim().toLowerCase();
  if (!/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(v)) return "application/octet-stream";
  // never render markup or scripts from a file address
  if (/(html|xml|javascript|ecmascript|svg)/.test(v)) return "application/octet-stream";
  return v;
}
