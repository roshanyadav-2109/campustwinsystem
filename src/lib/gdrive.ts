import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// An institution's own Google Drive as file storage. The school's admin connects one Google account
// (scope drive.file: the app sees only the files and folders it made itself). The refresh token sits in the
// database vault and is read only here, on the server. Browsers upload straight to Google through a resumable
// upload address made here; files are read back through the app, never by handing out the token.
//
// Folder tree under the root "CampusTwin – <school>": the caller passes the path, e.g.
//   ["2026-27", "Class 8 A", "Science", "Homework", "2026-12-04 Plants", "Submissions", "12 Asha Rao"]

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FOLDER = "application/vnd.google-apps.folder";
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file openid email";
export const DRIVE_BROKEN = "Google Drive was disconnected; reconnect it in Settings → Files.";

type Conn = { refresh: string; root: string; email: string };

// ---- names and queries (pure, exported for tests) ----

/** A folder or file name Drive and our path cache both accept: no slashes or control characters, 1–120 chars. */
export function cleanName(s: string): string {
  const t = String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[\/\\]/g, "-").replace(/\s+/g, " ").trim().slice(0, 120);
  return t || "Untitled";
}
/** A value inside a Drive search query, between single quotes. */
export function qEscape(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}
export function folderQuery(parent: string, name: string): string {
  return `'${qEscape(parent)}' in parents and name = '${qEscape(name)}' and mimeType = '${FOLDER}' and trashed = false`;
}
const ID = /^[A-Za-z0-9_-]{10,200}$/;

// ---- connection and access tokens ----

async function conn(schoolId: number): Promise<Conn | null> {
  const { data } = await createAdminClient().rpc("drive_get_token" as never, { p_school: schoolId } as never);
  const r = ((data ?? []) as unknown as { refresh_token: string; root_folder_id: string; google_email: string }[])[0];
  return r?.refresh_token ? { refresh: r.refresh_token, root: r.root_folder_id, email: r.google_email } : null;
}

const TOKENS = new Map<number, { token: string; exp: number; root: string }>();

export class DriveError extends Error {}

/** Exchange a refresh token for a fresh access token. Exported for the connect callback. */
export async function refreshAccess(refresh: string): Promise<{ token: string; expiresIn: number } | { error: string }> {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID ?? "", client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "", refresh_token: refresh, grant_type: "refresh_token" }),
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!r.ok || !j.access_token) return { error: j.error || `status ${r.status}` };
  return { token: j.access_token, expiresIn: Number(j.expires_in ?? 3600) };
}

async function access(schoolId: number): Promise<{ token: string; root: string }> {
  const hit = TOKENS.get(schoolId);
  if (hit && hit.exp > Date.now() + 60_000) return hit;
  const c = await conn(schoolId);
  if (!c) throw new DriveError("Google Drive is not connected for this institution.");
  const t = await refreshAccess(c.refresh);
  if ("error" in t) {
    if (t.error === "invalid_grant" || t.error === "unauthorized_client") {
      await createAdminClient().rpc("drive_mark_broken" as never, { p_school: schoolId, p_reason: t.error } as never);
      TOKENS.delete(schoolId);
      throw new DriveError(DRIVE_BROKEN);
    }
    throw new DriveError("Google Drive did not answer. Please try again.");
  }
  const v = { token: t.token, exp: Date.now() + t.expiresIn * 1000, root: c.root };
  if (TOKENS.size > 500) TOKENS.clear();
  TOKENS.set(schoolId, v);
  return v;
}

async function gfetch(schoolId: number, url: string, init: RequestInit = {}): Promise<Response> {
  const { token } = await access(schoolId);
  const r = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } });
  if (r.status === 401) {
    // token revoked early: try once more with a fresh one
    TOKENS.delete(schoolId);
    const again = await access(schoolId);
    return fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${again.token}` } });
  }
  return r;
}

/** Make a folder with a raw access token (used by the connect callback for the root). */
export async function createFolderWithToken(token: string, name: string, parent?: string): Promise<string> {
  const r = await fetch(`${API}/files?fields=id`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name: cleanName(name), mimeType: FOLDER, ...(parent ? { parents: [parent] } : {}) }),
  });
  const j = (await r.json().catch(() => ({}))) as { id?: string };
  if (!r.ok || !j.id) throw new DriveError(`Could not make a folder in Google Drive (${r.status}).`);
  return j.id;
}

// ---- folders ----

async function findOrMakeFolder(schoolId: number, parent: string, name: string): Promise<string> {
  const q = new URLSearchParams({ q: folderQuery(parent, name), fields: "files(id)", pageSize: "1", spaces: "drive" });
  const r = await gfetch(schoolId, `${API}/files?${q}`);
  if (r.ok) {
    const j = (await r.json()) as { files?: { id: string }[] };
    if (j.files?.[0]?.id) return j.files[0].id;
  } else if (r.status === 404) {
    throw new DriveError("missing-parent");
  }
  const { token } = await access(schoolId);
  return createFolderWithToken(token, name, parent);
}

async function ensureFolder(schoolId: number, path: string[], root: string): Promise<string> {
  const admin = createAdminClient();
  let parent = root;
  const parts: string[] = [];
  for (const raw of path) {
    parts.push(cleanName(raw));
    const key = parts.join("/");
    const { data: cached } = await admin.rpc("drive_folder_get" as never, { p_school: schoolId, p_path: key } as never);
    if (cached) { parent = String(cached); continue; }
    const id = await findOrMakeFolder(schoolId, parent, parts[parts.length - 1]);
    await admin.rpc("drive_folder_put" as never, { p_school: schoolId, p_path: key, p_folder: id } as never);
    parent = id;
  }
  return parent;
}

// ---- the interface the rest of the app uses ----

export async function driveStatus(schoolId: number): Promise<{ connected: boolean; email?: string; broken?: string }> {
  const { data } = await createAdminClient().from("drive_connection" as never).select("google_email, status, broken_reason").eq("school_id", schoolId).maybeSingle();
  const r = data as { google_email: string; status: string; broken_reason: string | null } | null;
  if (!r) return { connected: false };
  if (r.status !== "ok") return { connected: false, email: r.google_email, broken: DRIVE_BROKEN };
  return { connected: true, email: r.google_email };
}

/** A resumable upload address for the browser to PUT the file's bytes to (Google answers with JSON {id}). */
export async function driveStartUpload(schoolId: number, folderPath: string[], name: string, mime: string, size: number, origin: string): Promise<{ uploadUrl: string; folderId: string }> {
  if (!Number.isFinite(size) || size <= 0) throw new DriveError("The file is empty.");
  const { root } = await access(schoolId);
  let folderId: string;
  try {
    folderId = await ensureFolder(schoolId, folderPath, root);
  } catch (e) {
    if (!(e instanceof DriveError) || e.message !== "missing-parent") throw e;
    // a folder was deleted in Drive: forget the cached tree and make it again
    if (folderPath.length) await createAdminClient().rpc("drive_folder_forget" as never, { p_school: schoolId, p_path: cleanName(folderPath[0]) } as never);
    try { folderId = await ensureFolder(schoolId, folderPath, root); }
    catch { throw new DriveError("The CampusTwin folder in Google Drive is missing; reconnect Drive in Settings → Files."); }
  }
  const r = await gfetch(schoolId, `${UPLOAD}/files?uploadType=resumable&fields=id`, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": mime, "X-Upload-Content-Length": String(size), Origin: origin },
    body: JSON.stringify({ name: cleanName(name), parents: [folderId], mimeType: mime }),
  });
  const loc = r.headers.get("location");
  if (r.status === 404 && folderPath.length) {
    await createAdminClient().rpc("drive_folder_forget" as never, { p_school: schoolId, p_path: cleanName(folderPath[0]) } as never);
    throw new DriveError("The Drive folder was moved or deleted. Please try the upload again.");
  }
  if (r.status === 403) throw new DriveError("Google Drive refused the upload (the Drive may be full).");
  if (!r.ok || !loc) throw new DriveError("Google Drive did not accept the upload. Please try again.");
  return { uploadUrl: loc, folderId };
}

export async function driveFileMeta(schoolId: number, fileId: string): Promise<{ size: number; mimeType: string; parents: string[] } | null> {
  if (!ID.test(fileId)) return null;
  const r = await gfetch(schoolId, `${API}/files/${fileId}?fields=size,mimeType,parents,trashed`);
  if (!r.ok) return null;
  const j = (await r.json()) as { size?: string; mimeType?: string; parents?: string[]; trashed?: boolean };
  if (j.trashed) return null;
  return { size: Number(j.size ?? 0), mimeType: j.mimeType ?? "application/octet-stream", parents: j.parents ?? [] };
}

/** The file's bytes, streamed through (Range passed on, so videos can seek). */
export async function driveStream(schoolId: number, fileId: string, range?: string | null): Promise<Response> {
  if (!ID.test(fileId)) return new Response("Not found", { status: 404 });
  const r = await gfetch(schoolId, `${API}/files/${fileId}?alt=media`, { headers: range ? { Range: range } : {} });
  if (!r.ok && r.status !== 206) return new Response(r.status === 404 ? "Not found" : "Not available", { status: r.status === 404 ? 404 : 502 });
  const h = new Headers({ "Cache-Control": "private, max-age=0, no-store", "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff" });
  for (const k of ["content-type", "content-length", "content-range"]) { const v = r.headers.get(k); if (v) h.set(k, v); }
  return new Response(r.body, { status: r.status, headers: h });
}

/** Move a file to the Drive's bin (Google empties it after 30 days, so a mistake can be undone there). */
export async function driveDelete(schoolId: number, fileId: string): Promise<void> {
  if (!ID.test(fileId)) return;
  try {
    await gfetch(schoolId, `${API}/files/${fileId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: true }) });
  } catch { /* best effort */ }
}

export async function revokeToken(token: string): Promise<void> {
  try {
    await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }) });
  } catch { /* best effort */ }
}

/** Stop using this Drive: the token is revoked at Google and forgotten here. Files already there stay in that Drive. */
export async function driveDisconnect(schoolId: number): Promise<void> {
  const c = await conn(schoolId).catch(() => null);
  if (c) await revokeToken(c.refresh);
  TOKENS.delete(schoolId);
  const { error } = await createAdminClient().rpc("drive_disconnect" as never, { p_school: schoolId } as never);
  if (error) throw new DriveError("Could not disconnect Google Drive.");
}

// ---- the connect handshake's cookie: signed, so nobody can point another school's storage at their Drive ----

export type ConnectState = { state: string; schoolId: number; staffId: number; userId: string; origin: string; exp: number };
const enc = new TextEncoder();
async function hmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode("drive-connect:" + (process.env.GOOGLE_CLIENT_SECRET ?? "")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
  return Buffer.from(sig).toString("base64url");
}
export async function signState(s: ConnectState): Promise<string> {
  const body = Buffer.from(JSON.stringify(s)).toString("base64url");
  return `${body}.${await hmac(body)}`;
}
export async function readState(v: string | undefined | null): Promise<ConnectState | null> {
  if (!v || !process.env.GOOGLE_CLIENT_SECRET) return null;
  const [body, sig] = v.split(".");
  if (!body || !sig) return null;
  const want = await hmac(body);
  if (want.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  if (diff) return null;
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString()) as ConnectState;
    return s.exp > Date.now() ? s : null;
  } catch { return null; }
}
