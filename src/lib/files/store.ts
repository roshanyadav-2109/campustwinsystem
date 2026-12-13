import "server-only";
import { physicalKey, STORE_BINDING, type Store } from "@/core/file-token";

// The file stores as this Worker's R2 bindings (wrangler.jsonc). Live: each store its own bucket. The demo: one bucket
// (eternity-sandbox-files) with a folder per store (FILES_SHARED=1). A store with no binding here is "not set up".

type R2Obj = { size: number; httpEtag: string; etag: string; httpMetadata?: { contentType?: string } };
type R2Bucket = {
  head(key: string): Promise<R2Obj | null>;
  get(key: string): Promise<(R2Obj & { body: ReadableStream }) | null>;
  put(key: string, body: ArrayBuffer | ReadableStream | Uint8Array, opts?: { httpMetadata?: { contentType?: string } }): Promise<R2Obj | null>;
  delete(key: string | string[]): Promise<void>;
};

async function env(): Promise<Record<string, unknown> | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    return getCloudflareContext().env as unknown as Record<string, unknown>;
  } catch {
    return null;
  }
}

export type StoreHandle = {
  head(key: string): Promise<{ size: number; contentType: string; etag: string | null } | null>;
  /** the bytes, for the server itself (a preview); people open files through signed links */
  get(key: string): Promise<{ body: ReadableStream; size: number } | null>;
  put(key: string, body: ArrayBuffer | Uint8Array, contentType: string): Promise<boolean>;
  del(key: string): Promise<boolean>;
};

/** A store, or null when this Worker has no binding for it. */
export async function fileStore(store: Store): Promise<StoreHandle | null> {
  const e = await env();
  const b = e?.[STORE_BINDING[store]] as R2Bucket | undefined;
  if (!b) return null;
  const shared = e?.FILES_SHARED === "1";
  const k = (key: string) => physicalKey(store, key, shared);
  return {
    async head(key) {
      try {
        const o = await b.head(k(key));
        return o ? { size: o.size, contentType: (o.httpMetadata?.contentType ?? "").split(";")[0].trim().toLowerCase(), etag: o.etag || null } : null;
      } catch { return null; }
    },
    async get(key) {
      try { const o = await b.get(k(key)); return o ? { body: o.body, size: o.size } : null; } catch { return null; }
    },
    async put(key, body, contentType) {
      try { return !!(await b.put(k(key), body, { httpMetadata: { contentType: contentType || "application/octet-stream" } })); } catch { return false; }
    },
    async del(key) {
      try { await b.delete(k(key)); return true; } catch { return false; }
    },
  };
}
export async function storeReady(store: Store): Promise<boolean> { return !!(await fileStore(store)); }
