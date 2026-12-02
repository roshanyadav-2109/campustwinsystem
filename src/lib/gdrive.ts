import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// An institution's own Google Drive as file storage. The school's admin connects one Google account
// (scope drive.file: the app sees only the files and folders it made itself). The refresh token sits in the
// database vault and is read only here, on the server. Browsers upload straight to Google through a resumable
// upload address made here; files are read back through the app, never by handing out the token.
//
// Folder tree under the root "CampusTwin – <school>": the caller passes the path, e.g.
//   ["2026-27", "Class 8 A", "Science", "Homework", "2026-12-04 Plants", "Submissions", "12 Asha Rao"]
//
// The same code also serves a student's or parent's OWN Google Drive (0235): a person connects their account
// from the homework page and their hand-ins go to "CampusTwin / <child> / ..." in their Drive. A "source" says
// whose Drive a call is for: the institution's (by school id) or a person's (by auth user id).

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FOLDER = "application/vnd.google-apps.folder";
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file openid email";
export const DRIVE_BROKEN = "Google Drive was disconnected; reconnect it in Settings → Files.";
export const PERSONAL_BROKEN = "Your Google Drive was disconnected. Connect it again on the homework page, or your files go to the institution's storage.";

type Conn = { refresh: string; root: string; email: string };
type Src = { kind: "school"; id: number } | { kind: "user"; id: string };
const forSchool = (id: number): Src => ({ kind: "school", id });
const forUser = (id: string): Src => ({ kind: "user", id });
const srcKey = (s: Src) => `${s.kind}:${s.id}`;
const brokenText = (s: Src) => (s.kind === "school" ? DRIVE_BROKEN : PERSONAL_BROKEN);
// the server-only database functions for each kind of source (0234 for schools, 0235 for people)
const RPC = {
  school: { token: "drive_get_token", broken: "drive_mark_broken", get: "drive_folder_get", put: "drive_folder_put", forget: "drive_folder_forget", arg: "p_school" },
  user: { token: "pdrive_get_token", broken: "pdrive_mark_broken", get: "pdrive_folder_get", put: "pdrive_folder_put", forget: "pdrive_folder_forget", arg: "p_user" },
} as const;
const rpcArgs = (s: Src, more: Record<string, unknown> = {}) => ({ [RPC[s.kind].arg]: s.id, ...more });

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

async function conn(src: Src): Promise<Conn | null> {
  const { data } = await createAdminClient().rpc(RPC[src.kind].token as never, rpcArgs(src) as never);
  const r = ((data ?? []) as unknown as { refresh_token: string; root_folder_id: string; google_email: string }[])[0];
  return r?.refresh_token ? { refresh: r.refresh_token, root: r.root_folder_id, email: r.google_email } : null;
}

const TOKENS = new Map<string, { token: string; exp: number; root: string }>();

export class DriveError extends Error {}
/** Thrown when the Drive is not connected or its owner has taken back access (the connection is marked broken). */
export class DriveBroken extends DriveError {}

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

async function access(src: Src): Promise<{ token: string; root: string }> {
  const key = srcKey(src);
  const hit = TOKENS.get(key);
  if (hit && hit.exp > Date.now() + 60_000) return hit;
  const c = await conn(src);
  if (!c) throw new DriveBroken(src.kind === "school" ? "Google Drive is not connected for this institution." : PERSONAL_BROKEN);
  const t = await refreshAccess(c.refresh);
  if ("error" in t) {
    if (t.error === "invalid_grant" || t.error === "unauthorized_client") {
      await createAdminClient().rpc(RPC[src.kind].broken as never, rpcArgs(src, { p_reason: t.error }) as never);
      TOKENS.delete(key);
      throw new DriveBroken(brokenText(src));
    }
    throw new DriveError("Google Drive did not answer. Please try again.");
  }
  const v = { token: t.token, exp: Date.now() + t.expiresIn * 1000, root: c.root };
  if (TOKENS.size > 500) TOKENS.clear();
  TOKENS.set(key, v);
  return v;
}

async function gfetch(src: Src, url: string, init: RequestInit = {}): Promise<Response> {
  const { token } = await access(src);
  const r = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } });
  if (r.status === 401) {
    // token revoked early: try once more with a fresh one
    TOKENS.delete(srcKey(src));
    const again = await access(src);
    return fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${again.token}` } });
  }
  return r;
}

/** Make a folder with a raw access token (used by the connect callbacks for the root). */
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

/** An app-made folder with this name at the top of the Drive, if one is still there (reconnecting reuses it). */
export async function findFolderWithToken(token: string, name: string): Promise<string | null> {
  const q = new URLSearchParams({ q: folderQuery("root", cleanName(name)), fields: "files(id)", pageSize: "1", spaces: "drive" });
  const r = await fetch(`${API}/files?${q}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const j = (await r.json().catch(() => ({}))) as { files?: { id: string }[] };
  return j.files?.[0]?.id ?? null;
}

// ---- folders ----

async function findOrMakeFolder(src: Src, parent: string, name: string): Promise<string> {
  const q = new URLSearchParams({ q: folderQuery(parent, name), fields: "files(id)", pageSize: "1", spaces: "drive" });
  const r = await gfetch(src, `${API}/files?${q}`);
  if (r.ok) {
    const j = (await r.json()) as { files?: { id: string }[] };
    if (j.files?.[0]?.id) return j.files[0].id;
  } else if (r.status === 404) {
    throw new DriveError("missing-parent");
  }
  const { token } = await access(src);
  return createFolderWithToken(token, name, parent);
}

async function ensureFolder(src: Src, path: string[], root: string): Promise<string> {
  const admin = createAdminClient();
  let parent = root;
  const parts: string[] = [];
  for (const raw of path) {
    parts.push(cleanName(raw));
    const key = parts.join("/");
    const { data: cached } = await admin.rpc(RPC[src.kind].get as never, rpcArgs(src, { p_path: key }) as never);
    if (cached) { parent = String(cached); continue; }
    const id = await findOrMakeFolder(src, parent, parts[parts.length - 1]);
    await admin.rpc(RPC[src.kind].put as never, rpcArgs(src, { p_path: key, p_folder: id }) as never);
    parent = id;
  }
  return parent;
}

// ---- the calls, for either kind of Drive ----

async function startUpload(src: Src, folderPath: string[], name: string, mime: string, size: number, origin: string): Promise<{ uploadUrl: string; folderId: string }> {
  if (!Number.isFinite(size) || size <= 0) throw new DriveError("The file is empty.");
  const { root } = await access(src);
  const forget = async () => {
    if (folderPath.length) await createAdminClient().rpc(RPC[src.kind].forget as never, rpcArgs(src, { p_path: cleanName(folderPath[0]) }) as never);
  };
  let folderId: string;
  try {
    folderId = await ensureFolder(src, folderPath, root);
  } catch (e) {
    if (!(e instanceof DriveError) || e.message !== "missing-parent") throw e;
    // a folder was deleted in Drive: forget the cached tree and make it again
    await forget();
    try { folderId = await ensureFolder(src, folderPath, root); }
    catch {
      throw new DriveError(src.kind === "school"
        ? "The CampusTwin folder in Google Drive is missing; reconnect Drive in Settings → Files."
        : "The CampusTwin folder in your Google Drive is missing. Disconnect and connect your Drive again on the homework page.");
    }
  }
  const r = await gfetch(src, `${UPLOAD}/files?uploadType=resumable&fields=id`, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": mime, "X-Upload-Content-Length": String(size), Origin: origin },
    body: JSON.stringify({ name: cleanName(name), parents: [folderId], mimeType: mime }),
  });
  const loc = r.headers.get("location");
  if (r.status === 404 && folderPath.length) {
    await forget();
    throw new DriveError("The Drive folder was moved or deleted. Please try the upload again.");
  }
  if (r.status === 403) throw new DriveError("Google Drive refused the upload (the Drive may be full).");
  if (!r.ok || !loc) throw new DriveError("Google Drive did not accept the upload. Please try again.");
  return { uploadUrl: loc, folderId };
}

export type DriveMeta = { size: number; mimeType: string; parents: string[]; md5: string | null; trashed: boolean };
async function fileMeta(src: Src, fileId: string): Promise<DriveMeta | null> {
  if (!ID.test(fileId)) return null;
  const r = await gfetch(src, `${API}/files/${fileId}?fields=size,mimeType,parents,trashed,md5Checksum`);
  if (!r.ok) return null;
  const j = (await r.json()) as { size?: string; mimeType?: string; parents?: string[]; trashed?: boolean; md5Checksum?: string };
  return { size: Number(j.size ?? 0), mimeType: j.mimeType ?? "application/octet-stream", parents: j.parents ?? [], md5: j.md5Checksum ?? null, trashed: !!j.trashed };
}

/** The file's bytes, streamed through (Range passed on, so videos can seek). */
async function stream(src: Src, fileId: string, range?: string | null): Promise<Response> {
  if (!ID.test(fileId)) return new Response("Not found", { status: 404 });
  const r = await gfetch(src, `${API}/files/${fileId}?alt=media`, { headers: range ? { Range: range } : {} });
  if (!r.ok && r.status !== 206) return new Response(r.status === 404 ? "Not found" : "Not available", { status: r.status === 404 ? 404 : 502 });
  const h = new Headers({ "Cache-Control": "private, max-age=0, no-store", "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff" });
  for (const k of ["content-type", "content-length", "content-range"]) { const v = r.headers.get(k); if (v) h.set(k, v); }
  return new Response(r.body, { status: r.status, headers: h });
}

/** Move a file to the Drive's bin (Google empties it after 30 days, so a mistake can be undone there). */
async function trash(src: Src, fileId: string): Promise<void> {
  if (!ID.test(fileId)) return;
  try {
    await gfetch(src, `${API}/files/${fileId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: true }) });
  } catch { /* best effort */ }
}

// ---- the institution's Drive (0234) ----

export async function driveStatus(schoolId: number): Promise<{ connected: boolean; email?: string; broken?: string }> {
  const { data } = await createAdminClient().from("drive_connection" as never).select("google_email, status, broken_reason").eq("school_id", schoolId).maybeSingle();
  const r = data as { google_email: string; status: string; broken_reason: string | null } | null;
  if (!r) return { connected: false };
  if (r.status !== "ok") return { connected: false, email: r.google_email, broken: DRIVE_BROKEN };
  return { connected: true, email: r.google_email };
}

/** A resumable upload address for the browser to PUT the file's bytes to (Google answers with JSON {id}). */
export async function driveStartUpload(schoolId: number, folderPath: string[], name: string, mime: string, size: number, origin: string): Promise<{ uploadUrl: string; folderId: string }> {
  return startUpload(forSchool(schoolId), folderPath, name, mime, size, origin);
}

export async function driveFileMeta(schoolId: number, fileId: string): Promise<{ size: number; mimeType: string; parents: string[]; md5: string | null } | null> {
  const m = await fileMeta(forSchool(schoolId), fileId);
  return m && !m.trashed ? m : null;
}

export async function driveStream(schoolId: number, fileId: string, range?: string | null): Promise<Response> {
  return stream(forSchool(schoolId), fileId, range);
}

export async function driveDelete(schoolId: number, fileId: string): Promise<void> {
  return trash(forSchool(schoolId), fileId);
}

export async function revokeToken(token: string): Promise<void> {
  try {
    await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }) });
  } catch { /* best effort */ }
}

/** Stop using this Drive: the token is revoked at Google and forgotten here. Files already there stay in that Drive. */
export async function driveDisconnect(schoolId: number): Promise<void> {
  const c = await conn(forSchool(schoolId)).catch(() => null);
  if (c) await revokeToken(c.refresh);
  TOKENS.delete(srcKey(forSchool(schoolId)));
  const { error } = await createAdminClient().rpc("drive_disconnect" as never, { p_school: schoolId } as never);
  if (error) throw new DriveError("Could not disconnect Google Drive.");
}

// ---- a person's own Drive (0235) ----

export async function personalStatus(userId: string): Promise<{ connected: boolean; email?: string; broken?: string }> {
  const { data } = await createAdminClient().from("personal_drive_connection" as never).select("google_email, status").eq("user_id", userId).maybeSingle();
  const r = data as { google_email: string; status: string } | null;
  if (!r) return { connected: false };
  if (r.status !== "ok") return { connected: false, email: r.google_email, broken: PERSONAL_BROKEN };
  return { connected: true, email: r.google_email };
}

export async function personalStartUpload(userId: string, folderPath: string[], name: string, mime: string, size: number, origin: string): Promise<{ uploadUrl: string; folderId: string }> {
  return startUpload(forUser(userId), folderPath, name, mime, size, origin);
}

/** What the person's Drive holds for this file: its details, "missing" (deleted or in the bin) or "broken" (access taken back). */
export async function personalFileCheck(userId: string, fileId: string): Promise<DriveMeta | "missing" | "broken"> {
  try {
    const m = await fileMeta(forUser(userId), fileId);
    return !m || m.trashed ? "missing" : m;
  } catch (e) {
    if (e instanceof DriveBroken) return "broken";
    throw e;
  }
}

export async function personalStream(userId: string, fileId: string, range?: string | null): Promise<Response> {
  return stream(forUser(userId), fileId, range);
}

export async function personalDelete(userId: string, fileId: string): Promise<void> {
  try { await trash(forUser(userId), fileId); } catch { /* best effort: their Drive, their file */ }
}

/** Stop using this person's Drive: the token is revoked at Google and forgotten here. Their files stay in their Drive. */
export async function personalDisconnect(userId: string): Promise<void> {
  const c = await conn(forUser(userId)).catch(() => null);
  if (c) await revokeToken(c.refresh);
  TOKENS.delete(srcKey(forUser(userId)));
  const { error } = await createAdminClient().rpc("pdrive_disconnect" as never, { p_user: userId } as never);
  if (error) throw new DriveError("Could not disconnect Google Drive.");
}

/** Keep a person's own Drive connected from the tokens of their Google sign-in (when the institution's files follow
 *  sign-in). Finds or makes the "CampusTwin" folder and saves the refresh token in the vault. A token of a different
 *  Google account saved earlier is revoked; the same account's is not (revoking it would end the new grant too). */
export async function savePersonalGoogleFromLogin(userId: string, t: { accessToken: string; refreshToken: string; email: string }): Promise<void> {
  const admin = createAdminClient();
  const root = (await findFolderWithToken(t.accessToken, "CampusTwin")) ?? (await createFolderWithToken(t.accessToken, "CampusTwin"));
  const [{ data: old }, { data: was }] = await Promise.all([
    admin.rpc("pdrive_get_token" as never, { p_user: userId } as never),
    admin.from("personal_drive_connection" as never).select("google_email").eq("user_id", userId).maybeSingle(),
  ]);
  const oldToken = ((old ?? []) as unknown as { refresh_token: string }[])[0]?.refresh_token;
  const oldEmail = (was as { google_email?: string } | null)?.google_email?.toLowerCase();
  const { error } = await admin.rpc("pdrive_save_connection" as never, { p_user: userId, p_email: t.email, p_refresh: t.refreshToken, p_root: root } as never);
  if (error) throw new DriveError("Could not keep the Google Drive connection.");
  TOKENS.delete(srcKey(forUser(userId)));
  if (oldToken && oldToken !== t.refreshToken && oldEmail && oldEmail !== t.email.toLowerCase()) await revokeToken(oldToken);
}

// ---- the connect handshakes' cookies: signed, so nobody can point another school's (or person's) storage at their Drive ----

const enc = new TextEncoder();
async function hmac(data: string, purpose: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(purpose + (process.env.GOOGLE_CLIENT_SECRET ?? "")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
  return Buffer.from(sig).toString("base64url");
}
async function sign(obj: object, purpose: string): Promise<string> {
  const body = Buffer.from(JSON.stringify(obj)).toString("base64url");
  return `${body}.${await hmac(body, purpose)}`;
}
async function read<T extends { exp: number }>(v: string | undefined | null, purpose: string): Promise<T | null> {
  if (!v || !process.env.GOOGLE_CLIENT_SECRET) return null;
  const [body, sig] = v.split(".");
  if (!body || !sig) return null;
  const want = await hmac(body, purpose);
  if (want.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  if (diff) return null;
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString()) as T;
    return s.exp > Date.now() ? s : null;
  } catch { return null; }
}

// the institution's handshake
export type ConnectState = { state: string; schoolId: number; staffId: number; userId: string; origin: string; exp: number };
export const signState = (s: ConnectState) => sign(s, "drive-connect:");
export const readState = (v: string | undefined | null) => read<ConnectState>(v, "drive-connect:");

// a person's handshake (signed apart, so one can't stand in for the other)
export type PersonalState = { state: string; userId: string; next: string; origin: string; exp: number };
export const signPersonalState = (s: PersonalState) => sign(s, "drive-personal:");
export const readPersonalState = (v: string | undefined | null) => read<PersonalState>(v, "drive-personal:");
