// The file address, the part that runs in CampusTwin's Worker entry before Next.js (cf-worker.ts): uploads and public files.
// Opening a private file needs the person's session and a fresh access check, so it runs in the app (src/app/files/g/[token]).
//
//   PUT     /files/u/<token>        an upload the server allowed (store, exact key, type, most bytes, ~5 minutes)
//   OPTIONS /files/u/<token>        the browser's CORS check (only from https://<one label>.campustwin.org, or the custom address)
//   GET     /files/public/<key>     a public file of the media store (logos, public photos), cached at the edge
//
// Served on media.campustwin.org (the demo: media-sbx) and on institutions' own addresses; any other of our addresses says 404.
// Rules for every token: src/core/file-token.ts.
import { STORE_BINDING, SECRET_NAME, filesOrigin, mediaHost, physicalKey, safeKey, sendType, dispositionFor, verifyFileToken, type FileToken, type Product } from "./file-token";

type R2Like = {
  put(key: string, body: ReadableStream | null, opts?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<{ body: ReadableStream; size: number; httpEtag: string; httpMetadata?: { contentType?: string } } | null>;
};
export type FilesEnv = Record<string, unknown> & { FILES_SHARED?: string; FILES_HOST_SUFFIX?: string };

const MAX_UPLOAD = 100 * 1024 * 1024; // a Worker takes at most 100 MB in one request
const ORIGIN_RE = /^https:\/\/[a-z0-9-]+\.campustwin\.org$/;

const plain = (status: number, text: string, extra: Record<string, string> = {}) =>
  new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra } });

export function secretFrom(env: FilesEnv) {
  return (p: Product) => { const v = env[SECRET_NAME[p]]; return typeof v === "string" ? v : undefined; };
}
export const bucketFrom = (env: FilesEnv, t: Pick<FileToken, "b">) => (env[STORE_BINDING[t.b]] as R2Like | undefined) ?? null;

/** Where this request is: the media address, a custom address (registered: the entry checked), or another of ours (null). */
export function filesHostKind(host: string, env: FilesEnv): "media" | "custom" | null {
  const h = host.split(":")[0].toLowerCase();
  const o = filesOrigin(h, env.FILES_HOST_SUFFIX ?? "");
  if (o.custom) return "custom";
  return h === mediaHost(env.FILES_HOST_SUFFIX ?? "") ? "media" : null;
}
/** The link was made for this address: a custom address for itself, the media address for none. */
export const hostFits = (t: FileToken, kind: "media" | "custom", host: string) =>
  kind === "custom" ? t.h === host.split(":")[0].toLowerCase() : !t.h;

function cors(req: Request, kind: "media" | "custom", host: string): Record<string, string> | null {
  const origin = req.headers.get("origin");
  if (!origin) return {};
  const ok = kind === "media" ? ORIGIN_RE.test(origin) : origin === `https://${host}`;
  if (!ok) return null;
  return { "access-control-allow-origin": origin, vary: "Origin", "access-control-allow-methods": "PUT, OPTIONS", "access-control-allow-headers": "content-type",
    "access-control-max-age": "600", "access-control-expose-headers": "etag" };
}

/**
 * Uploads and public files; null for anything the app answers (/files/g/...) or that is not a file address.
 * `customSlug`: on a custom CampusTwin address, its institution (public files must be that institution's).
 */
export async function filesEdge(req: Request, env: FilesEnv, ctx: { waitUntil(p: Promise<unknown>): void }, customSlug: string | null): Promise<Response | null> {
  const url = new URL(req.url);
  if (!url.pathname.startsWith("/files/")) return null;
  const kind = filesHostKind(url.hostname, env);
  if (!kind) return plain(404, "Not found");
  const shared = env.FILES_SHARED === "1";

  if (url.pathname.startsWith("/files/u/")) {
    const head = cors(req, kind, url.hostname);
    if (head === null) return plain(403, "Not allowed from this page");
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: head });
    if (req.method !== "PUT") return plain(405, "Use PUT", head);
    const t = await verifyFileToken(secretFrom(env), url.pathname.slice("/files/u/".length));
    if (!t || t.m !== "u" || !hostFits(t, kind, url.hostname)) return plain(403, "This upload link is not valid or has expired. Please try again.", head);
    const len = Number(req.headers.get("content-length") ?? "");
    if (!Number.isFinite(len) || len < 1) return plain(411, "The file is empty or its size is unknown.", head);
    if (len > Math.min(t.z ?? MAX_UPLOAD, MAX_UPLOAD)) return plain(413, "The file is too large.", head);
    const sent = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (t.t && sent !== t.t.toLowerCase()) return plain(415, "This kind of file is not allowed here.", head);
    const bucket = bucketFrom(env, t);
    if (!bucket) return plain(503, "File storage is not set up yet.", head);
    try {
      await bucket.put(physicalKey(t.b, t.k, shared), req.body, { httpMetadata: { contentType: t.t || sent || "application/octet-stream" } });
    } catch (e) {
      console.error("[files] upload", String(e).slice(0, 160));
      return plain(502, "The file could not be stored. Please try again.", head);
    }
    return new Response(null, { status: 200, headers: { ...head, "cache-control": "no-store" } });
  }

  if (url.pathname.startsWith("/files/public/")) {
    if (req.method !== "GET" && req.method !== "HEAD") return plain(405, "Use GET");
    let key: string;
    try { key = decodeURIComponent(url.pathname.slice("/files/public/".length)); } catch { return plain(404, "Not found"); }
    // public files are the media store's, under an institution: schools/<slug>/..., universities/<slug>/...
    const m = /^(schools|universities)\/([a-z0-9][a-z0-9._-]{0,79})\/(.+)$/.exec(key);
    if (!safeKey(key) || !m) return plain(404, "Not found");
    if (kind === "custom") {
      const campus = /^campuses\/([a-z0-9][a-z0-9._-]{0,79})\//.exec(m[3])?.[1];
      if (!customSlug || (m[2] !== customSlug && campus !== customSlug)) return plain(404, "Not found");
    }
    const cache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
    const cacheKey = new Request(url.toString(), { method: "GET" });
    const hit = cache ? await cache.match(cacheKey) : undefined;
    if (hit) return req.method === "HEAD" ? new Response(null, hit) : hit;
    const bucket = bucketFrom(env, { b: "media" });
    if (!bucket) return plain(503, "File storage is not set up yet.");
    const obj = await bucket.get(physicalKey("media", key, shared));
    if (!obj) return plain(404, "Not found", { "cache-control": "public, max-age=60" });
    const type = sendType(obj.httpMetadata?.contentType);
    const res = new Response(obj.body, { headers: {
      "content-type": type, "content-length": String(obj.size), etag: obj.httpEtag,
      "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff",
      "content-disposition": dispositionFor(key.split("/").pop() ?? "file", type, false),
      "cross-origin-resource-policy": "cross-origin",
    } });
    if (cache) ctx.waitUntil(cache.put(cacheKey, res.clone()));
    return req.method === "HEAD" ? new Response(null, res) : res;
  }

  // /files/g/<token>: opened by the app (session and access check); anything else is not a file address
  return url.pathname.startsWith("/files/g/") ? null : plain(404, "Not found");
}
