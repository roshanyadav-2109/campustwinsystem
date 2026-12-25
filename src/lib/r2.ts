import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { HOST_SUFFIX } from "@/lib/host-slug";
import { mediaHost } from "@/core/file-token";
import { fileStore } from "@/lib/files/store";
import { fileLink, uploadLink, LINK_TTL } from "@/lib/files/links";

// Cloudflare R2 object storage, organised by a DEEP TOPOLOGICAL key structure so
// no tenant's files ever mix. The key prefix encodes the full org hierarchy:
//
//   standalone school:   schools/<school-slug>/<category>/<file>
//   university campus:    universities/<uni-slug>/campuses/<campus-slug>/<category>/<file>
//   university-level:     universities/<uni-slug>/<category>/<file>
//
// So a whole university = `universities/<slug>/`, one campus = that path's
// `campuses/<campus-slug>/`, and a standalone school = `schools/<slug>/`. Each is
// a clean, listable, independently-exportable/deletable prefix.
//
// Every file is in our R2, reached through this Worker's bindings (src/lib/files/store.ts), never with S3 keys.
// Public files (logos, photos): https://media.campustwin.org/files/public/<key> (demo: media-sbx), cached at the edge, or
// R2_PUBLIC_BASE when a public bucket address is set. Private files: short signed links made after the permission check
// (src/lib/files/links.ts), on the media address or the institution's own address. Uploads: the browser PUTs to a signed
// link on the same kind of address (src/core/files-gate.ts), never to r2.cloudflarestorage.com.

const PUBLIC_BASE = (process.env.R2_PUBLIC_BASE || `https://${mediaHost(HOST_SUFFIX)}/files/public`).replace(/\/+$/, "");
// Addresses public files had before (kept so an old link in the database is still recognised as ours)
const OLD_BASES = ["https://cdn.campustwin.org", "https://media.campustwin.org/files/public", "https://media-sbx.campustwin.org/files/public"].filter((b) => b !== PUBLIC_BASE);
const baseOf = (url: string) => [PUBLIC_BASE, ...OLD_BASES].find((b) => url.startsWith(b + "/")) ?? null;
const MEDIA_MAX = 10 * 1024 * 1024;
const PRIVATE_MAX = 100 * 1024 * 1024;

const seg = (s: string) => s.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);

// ---- Topology ----
export function schoolPrefix(schoolSlug: string, universitySlug?: string | null): string {
  return universitySlug
    ? `universities/${seg(universitySlug)}/campuses/${seg(schoolSlug)}`
    : `schools/${seg(schoolSlug)}`;
}
export function universityPrefix(universitySlug: string): string {
  return `universities/${seg(universitySlug)}`;
}

export function mediaKey(prefix: string, category: string, filename: string): string {
  return `${prefix}/${seg(category)}/${seg(filename)}`.replace(/\/+/g, "/");
}

// ---- File naming ----
// One clean extension; original filenames are never used (they carry spaces,
// unicode and sometimes personal info).
export function extFromType(contentType: string): string {
  return (contentType.split("/")[1] || "bin").toLowerCase().replace("jpeg", "jpg").replace("+xml", "").replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
}

// Category key builders — the ONLY way files get named, so every feature drops
// into the correct, non-mixing branch of the topology:
//   announcements -> announcements/<uuid>.<ext>   (unique per post)
//   student photo -> students/<id>/photo.<ext>    (one current photo per student)
//   staff photo   -> staff/<id>/photo.<ext>       (one current photo per teacher)
//   branding      -> brand/<logo|wordmark|login>.<ext>
//   documents     -> docs/<uuid>.<ext>
// Student/staff keys use the person's STABLE id, so class promotion (a DB
// enrolment change) never moves or orphans their files.
// ext: given for Office files, whose content type does not end in their extension
export function announcementKey(prefix: string, contentType: string, ext = extFromType(contentType)): string {
  return `${prefix}/announcements/${crypto.randomUUID()}.${ext}`;
}
export function studentPhotoKey(prefix: string, studentId: number, contentType: string): string {
  return `${prefix}/students/${studentId}/photo.${extFromType(contentType)}`;
}
export function staffPhotoKey(prefix: string, staffId: number, contentType: string): string {
  return `${prefix}/staff/${staffId}/photo.${extFromType(contentType)}`;
}
export function brandKey(prefix: string, which: "logo" | "wordmark" | "login-image", contentType: string): string {
  return `${prefix}/brand/${which}.${extFromType(contentType)}`;
}
export function documentKey(prefix: string, contentType: string): string {
  return `${prefix}/docs/${crypto.randomUUID()}.${extFromType(contentType)}`;
}
export function publicUrl(key: string): string { return `${PUBLIC_BASE}/${key}`; }
export function isOwnR2Url(url: string): boolean { return !!baseOf(url); }
// A file truly belongs to this tenant only if it sits under the tenant's prefix.
export function urlUnderPrefix(url: string, prefix: string): boolean {
  const key = keyFromUrl(url);
  return !!key && !key.includes("..") && key.startsWith(`${prefix}/`);
}

// Resolve a school's topological prefix (its university slug, if a campus).
export async function tenantPrefixForSchool(schoolId: number): Promise<string> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("school")
    .select("slug, university:university_id(slug)")
    .eq("id", schoolId)
    .maybeSingle();
  const schoolSlug = (data as { slug?: string } | null)?.slug ?? `school-${schoolId}`;
  const uniSlug = (data as { university?: { slug: string } | null } | null)?.university?.slug ?? null;
  return schoolPrefix(schoolSlug, uniSlug);
}

// The object key behind a public URL (for deletes), or null if not one of ours.
export function keyFromUrl(url: string | null | undefined): string | null {
  const base = url ? baseOf(url) : null;
  if (!url || !base) return null;
  return url.slice(base.length + 1).split(/[?#]/)[0];
}

// Delete an object so storage never keeps an orphan after a photo is replaced or
// removed. No-op for a blank/foreign URL. Never throws (best-effort cleanup).
export async function deleteObject(keyOrUrl: string | null | undefined): Promise<void> {
  if (!keyOrUrl) return;
  const key = keyOrUrl.startsWith("http") ? keyFromUrl(keyOrUrl) : keyOrUrl;
  if (!key) return;
  await (await fileStore("media"))?.del(key);
}

// Where the browser PUTs a public file (a photo or an image): the media address, or the institution's own address.
export async function presignPut(key: string, expiresSec = 300, type?: string): Promise<string> {
  return uploadLink({ store: "media", key, maxBytes: MEDIA_MAX, type, ttl: expiresSec });
}

// Personal documents (certificates, hand-ins, medical notes ...) are in the private store, which has no public address:
// read only through a short link made after the app checked who is asking, and only in that person's own session.
export async function presignPrivatePut(key: string, expiresSec = 300, opts: { maxBytes?: number; type?: string } = {}): Promise<string> {
  return uploadLink({ store: "private", key, maxBytes: Math.min(opts.maxBytes ?? PRIVATE_MAX, PRIVATE_MAX), type: opts.type, ttl: expiresSec });
}

export async function presignGet(key: string, expiresSec = LINK_TTL): Promise<string> {
  return fileLink({ store: "private", key, ttl: Math.min(expiresSec, LINK_TTL) });
}

// Certificates issued in Eternity Desk (0946) sit in Desk's own private store (keys desk/<org>/...), the store Desk keeps
// request files in. CampusTwin only reads them, for the student or parent the certificate belongs to (the database checks).
export async function presignDeskGetNamed(key: string, filename: string, expiresSec = LINK_TTL): Promise<string> {
  if (!/^desk\/[0-9a-f-]{36}\/[A-Za-z0-9._\/-]{1,360}$/.test(key) || key.includes("..")) throw new Error("Unsafe storage key");
  return fileLink({ store: "desk", key, name: filename, download: true, ttl: Math.min(expiresSec, LINK_TTL) });
}

// Certificates and other student documents: students/<id>/certificates/<uuid>.<ext>
export function certificateFileKey(prefix: string, studentId: number, contentType: string): string {
  return `${prefix}/students/${studentId}/certificates/${crypto.randomUUID()}.${extFromType(contentType)}`;
}

// What actually landed in the private store: its size and type, or null when nothing is there.
export async function headPrivate(key: string): Promise<{ size: number; contentType: string; etag: string | null } | null> {
  return (await (await fileStore("private"))?.head(key)) ?? null;
}

// Remove a private file. Never throws (best-effort cleanup).
export async function deletePrivate(key: string | null | undefined): Promise<void> {
  if (!key) return;
  await (await fileStore("private"))?.del(key);
}

// A short link that opens a private file under a given name (and as a download when asked).
export async function presignGetNamed(key: string, filename: string, download = false, expiresSec = LINK_TTL,
  more: { user?: string | null; check?: { f: string; sc?: string; a: Record<string, unknown> } } = {}): Promise<string> {
  return fileLink({ store: "private", key, name: filename, download, ttl: Math.min(expiresSec, LINK_TTL), ...more });
}

export { seg as keySegment };
