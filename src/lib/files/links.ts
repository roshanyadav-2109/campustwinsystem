import "server-only";
import { headers } from "next/headers";
import { HOST_SUFFIX, slugFromHost } from "@/lib/host-slug";
import { getVerifiedClaims } from "@/lib/supabase/server";
import { filesOrigin, signFileToken, SECRET_NAME, type FileToken, type Store } from "@/core/file-token";

// Making file links in CampusTwin (rules: src/core/file-token.ts). Only ever called AFTER the normal permission check.
// The link goes to the address the person is on: the institution's own address, else media.campustwin.org (demo: media-sbx).

export const LINK_TTL = 300;

/** The institution whose files these are, read from the address (not from the key): its slug and key prefix. */
type Inst = { inst: string; prefix: string };
const prefixCache = new Map<string, { at: number; v: string | null }>();
async function prefixForSlug(slug: string): Promise<string | null> {
  const hit = prefixCache.get(slug);
  if (hit && Date.now() - hit.at < 300_000) return hit.v;
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const admin = createAdminClient();
  let v: string | null = null;
  const { data: s } = await admin.from("school").select("slug, university:university_id(slug)").eq("slug", slug).maybeSingle();
  if (s) {
    const uni = (s as { university?: { slug: string } | null }).university?.slug;
    v = uni ? `universities/${uni}/campuses/${slug}/` : `schools/${slug}/`;
  } else {
    const { data: u } = await admin.from("university" as never).select("slug").eq("slug", slug).maybeSingle();
    if (u) v = `universities/${slug}/`;
  }
  prefixCache.set(slug, { at: Date.now(), v });
  if (prefixCache.size > 500) prefixCache.delete(prefixCache.keys().next().value as string);
  return v;
}

/** From the key alone: used only where the address names no institution (the console, a verification page). */
function instFromKey(store: Store, key: string): Inst | null {
  const p = key.split("/");
  if (store === "media" || store === "private") {
    if (p[0] === "schools" && p[1]) return { inst: p[1], prefix: `schools/${p[1]}/` };
    if (p[0] === "universities" && p[1] && p[2] === "campuses" && p[3]) return { inst: p[3], prefix: `universities/${p[1]}/campuses/${p[3]}/` };
    if (p[0] === "universities" && p[1]) return { inst: p[1], prefix: `universities/${p[1]}/` };
    return null;
  }
  return p[0] === store && p[1] ? { inst: p[1], prefix: `${store}/${p[1]}/` } : null;
}

async function institutionOf(store: Store, key: string, host: string | null): Promise<Inst> {
  // another product's store (a Desk certificate, an Ops photo): its own organisation folder; the database already checked the row
  if (store !== "media" && store !== "private") {
    const i = instFromKey(store, key);
    if (!i) throw new Error("Unsafe storage key");
    return i;
  }
  const slug = slugFromHost(host);
  if (slug && slug !== "console") {
    const prefix = await prefixForSlug(slug);
    if (prefix && key.startsWith(prefix)) return { inst: slug, prefix };
    // a university's address opening one of its campuses' files
    if (prefix?.startsWith("universities/") && !prefix.includes("/campuses/")) {
      const i = instFromKey(store, key);
      if (i && i.prefix.startsWith(prefix)) return { inst: slug, prefix };
    }
    throw new Error("This file belongs to another institution");
  }
  const i = instFromKey(store, key);
  if (!i) throw new Error("Unsafe storage key");
  return i;
}

export type LinkOpts = {
  store: Store; key: string;
  /** whose link: "session" (default) = the signed-in person; null = the link itself is the credential (public verification pages) */
  user?: string | null | "session";
  name?: string; download?: boolean; type?: string;
  /** a database check run again with the person's own session when the file is opened */
  check?: FileToken["c"];
  ttl?: number;
};

async function mint(mode: "g" | "u", o: LinkOpts & { maxBytes?: number }): Promise<string> {
  const h = await headers();
  const host = h.get("host");
  const where = filesOrigin(host, HOST_SUFFIX);
  const { inst, prefix } = await institutionOf(o.store, o.key, host);
  let user: string | undefined;
  if (o.user === undefined || o.user === "session") {
    const claims = await getVerifiedClaims();
    if (!claims?.sub) throw new Error("Please sign in again");
    user = claims.sub;
  } else if (o.user) user = o.user;
  const t: FileToken = {
    v: 1, p: "campustwin", b: o.store, m: mode, k: o.key, i: inst, s: prefix, e: Math.floor(Date.now() / 1000) + (o.ttl ?? LINK_TTL),
    ...(user && mode === "g" ? { u: user } : {}), ...(where.custom ? { h: where.custom } : {}),
    ...(o.name ? { n: o.name.slice(0, 180) } : {}), ...(o.download ? { d: 1 as const } : {}),
    ...(o.type ? { t: o.type.split(";")[0].trim().toLowerCase() } : {}), ...(o.maxBytes ? { z: Math.trunc(o.maxBytes) } : {}),
    ...(o.check && mode === "g" ? { c: o.check } : {}),
  };
  const token = await signFileToken(process.env[SECRET_NAME.campustwin] ?? "", t);
  return `${where.origin}/files/${mode}/${token}`;
}

/** A link that opens a private file for the signed-in person (about five minutes; their own session needed). */
export function fileLink(o: LinkOpts): Promise<string> { return mint("g", o); }
/** Where the browser PUTs one file: exact key, the type it must send, the most bytes. */
export function uploadLink(o: Omit<LinkOpts, "user" | "check" | "download" | "name"> & { maxBytes: number }): Promise<string> {
  return mint("u", { ...o, user: null });
}
